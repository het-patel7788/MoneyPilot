const mongoose = require('mongoose');
const Transaction = require('../models/Transaction');
const Wallet = require('../models/Wallet');
const {
  DEFAULT_WALLET_SLUGS,
  FORBIDDEN_TX_WALLETS,
  normalizeWallet
} = require('../utils/wallet');
const { isAllowedReceiptUrl, deleteReceiptByUrl } = require('../utils/cloudinary');
const {
  VALID_TYPES,
  MAX_MONEY_AMOUNT,
  sanitize,
  isReservedCategory,
  parseFiniteNumber,
  normalizeAmountByType,
  createDoc,
  runWithOptionalTransaction
} = require('../utils/transactionHelpers');

const validateTargetWallet = async (userId, rawWallet) => {
  const wallet = normalizeWallet(sanitize(rawWallet));
  if (FORBIDDEN_TX_WALLETS.has(wallet)) {
    return { error: 'Invalid wallet selected.' };
  }
  if (!DEFAULT_WALLET_SLUGS.has(wallet)) {
    const exists = await Wallet.exists({ userId, slug: wallet });
    if (!exists) {
      return { error: 'Selected wallet does not exist.' };
    }
  }
  return { wallet };
};

const hasInvestmentLifecycleEvents = async (userId, transactionId) => {
  return Boolean(
    await Transaction.exists({
      userId,
      _id: { $ne: transactionId },
      category: { $ne: 'Transfer' },
      $or: [{ parentId: transactionId }, { rootId: transactionId }]
    })
  );
};

// GET ALL TRANSACTIONS (Only for the logged-in user)
const getTransactions = async (req, res) => {
  try {
    const userId = req.userId;
    const transactions = await Transaction.find({ userId }).sort({ date: -1, createdAt: -1 });

    return res.status(200).json({ success: true, count: transactions.length, data: transactions });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, error: 'Server Error' });
  }
};

// CREATE TRANSACTION (Stamped with User ID)
const createTransaction = async (req, res) => {
  try {
    const userId = req.userId;
    const { date, deductFromWallet } = req.body;
    const imageUrl = req.body.imageUrl ? String(req.body.imageUrl).trim() : null;

    if (!isAllowedReceiptUrl(imageUrl, userId)) {
      return res.status(400).json({ success: false, error: 'Invalid receipt image URL.' });
    }

    const type = typeof req.body.type === 'string' ? req.body.type.trim().toLowerCase() : 'expense';
    if (!VALID_TYPES.has(type)) {
      return res.status(400).json({ success: false, error: 'Invalid transaction type.' });
    }

    const parsedAmount = parseFiniteNumber(req.body.amount);
    if (parsedAmount === null || Math.abs(parsedAmount) <= 0 || Math.abs(parsedAmount) > MAX_MONEY_AMOUNT) {
      return res.status(400).json({
        success: false,
        error: 'Amount must be a valid number greater than 0 and within allowed limits.'
      });
    }

    const rawCategory = sanitize(req.body.category);
    if (type !== 'investment' && isReservedCategory(rawCategory)) {
      return res.status(400).json({
        success: false,
        error: 'Category "Transfer" and "Trade" are reserved for investment records.'
      });
    }

    const walletCheck = await validateTargetWallet(userId, req.body.wallet);
    if (walletCheck.error) {
      return res.status(400).json({ success: false, error: walletCheck.error });
    }

    const normalizedAmount = normalizeAmountByType(parsedAmount, type);
    const text = sanitize(req.body.text) || 'Untitled Transaction';
    const category = type === 'investment' ? 'Investment' : (rawCategory || 'General');
    const wallet = walletCheck.wallet;
    const txDate = date ? new Date(date) : new Date();

    if (Number.isNaN(txDate.getTime())) {
      return res.status(400).json({ success: false, error: 'Invalid transaction date.' });
    }

    const shouldDeduct = type === 'investment' && deductFromWallet === true;

    const mainTransaction = await runWithOptionalTransaction(async (session) => {
      const createdMain = await createDoc(
        {
          userId,
          text,
          amount: normalizedAmount,
          type,
          category,
          wallet,
          date: txDate,
          imageUrl,
          rootId: null
        },
        session
      );

      if (shouldDeduct) {
        try {
          await createDoc(
            {
              userId,
              text: `Transfer to ${text}`,
              amount: -Math.abs(normalizedAmount),
              type: 'expense',
              category: 'Transfer',
              wallet,
              date: txDate,
              parentId: createdMain._id,
              rootId: createdMain._id
            },
            session
          );
        } catch (transferErr) {
          if (!session) {
            await Transaction.deleteOne({ _id: createdMain._id, userId });
          }
          throw transferErr;
        }
      }

      return createdMain;
    });

    return res.status(201).json({ success: true, data: mainTransaction });
  } catch (err) {
    if (err.name === 'ValidationError') {
      const messages = Object.values(err.errors).map((val) => val.message);
      return res.status(400).json({ success: false, error: messages.join(', ') });
    }
    console.error(err);
    return res.status(500).json({ success: false, error: 'Server Error' });
  }
};

// DELETE TRANSACTION (Only if you own it)
const deleteTransaction = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, error: 'Invalid ID format' });
    }

    const transaction = await Transaction.findOne({ _id: req.params.id, userId: req.userId });
    if (!transaction) {
      return res.status(404).json({ success: false, error: 'Not found or unauthorized' });
    }

    if (transaction.category === 'Transfer' || transaction.category === 'Trade') {
      return res.status(400).json({
        success: false,
        error: 'Linked investment transfers and trade exits cannot be deleted directly.'
      });
    }

    if (transaction.type === 'investment') {
      if (transaction.parentId) {
        return res.status(400).json({
          success: false,
          error: 'Rollover investment entries cannot be deleted directly. Manage them from Investment Details.'
        });
      }

      const hasLifecycle = await hasInvestmentLifecycleEvents(req.userId, transaction._id);
      if (hasLifecycle) {
        return res.status(400).json({
          success: false,
          error: 'Cannot delete: This investment has exit or rollover history. Manage it from Investment Details.'
        });
      }
    }

    const childReceipts = await Transaction.find({
      parentId: transaction._id,
      userId: req.userId,
      imageUrl: { $ne: null }
    }).select('imageUrl');

    const receiptUrls = [
      transaction.imageUrl,
      ...childReceipts.map((doc) => doc.imageUrl)
    ].filter(Boolean);

    await runWithOptionalTransaction(async (session) => {
      const opts = session ? { session } : undefined;
      await Transaction.deleteMany({ parentId: transaction._id, userId: req.userId }, opts);
      await Transaction.deleteOne({ _id: transaction._id, userId: req.userId }, opts);
    });

    if (receiptUrls.length > 0) {
      await Promise.allSettled(receiptUrls.map((url) => deleteReceiptByUrl(url, req.userId)));
    }

    return res.status(200).json({ success: true, data: {} });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, error: 'Server Error' });
  }
};

// UPDATE TRANSACTION (Only if you own it)
const updateTransaction = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, error: 'Invalid ID format' });
    }

    const existing = await Transaction.findOne({ _id: req.params.id, userId: req.userId });
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Not found or unauthorized' });
    }

    if (existing.category === 'Transfer' || existing.category === 'Trade') {
      return res.status(400).json({
        success: false,
        error: 'Linked investment transfers and trade exits cannot be edited directly.'
      });
    }

    if (existing.status === 'closed') {
      return res.status(400).json({
        success: false,
        error: 'Closed investments cannot be edited directly. Use Investment Details.'
      });
    }

    if (existing.type === 'investment') {
      if (existing.parentId) {
        return res.status(400).json({
          success: false,
          error: 'Rollover investment entries cannot be edited directly. Use Investment Details.'
        });
      }

      const hasLifecycle = await hasInvestmentLifecycleEvents(req.userId, existing._id);
      if (hasLifecycle) {
        return res.status(400).json({
          success: false,
          error: 'Investments with exit or rollover history must be edited from Investment Details.'
        });
      }
    }

    const updates = {};

    let effectiveType = existing.type;
    if (req.body.type !== undefined) {
      const requestedType = String(req.body.type).trim().toLowerCase();
      if (!VALID_TYPES.has(requestedType)) {
        return res.status(400).json({ success: false, error: 'Invalid transaction type.' });
      }
      if ((existing.type === 'investment') !== (requestedType === 'investment')) {
        return res.status(400).json({
          success: false,
          error: 'Cannot convert between Investment and Income/Expense. Delete and recreate instead.'
        });
      }
      effectiveType = requestedType;
      updates.type = effectiveType;
    }

    if (req.body.text !== undefined) {
      updates.text = sanitize(req.body.text) || existing.text;
    }

    if (req.body.category !== undefined) {
      const rawCategory = sanitize(req.body.category);
      if (effectiveType !== 'investment' && isReservedCategory(rawCategory)) {
        return res.status(400).json({
          success: false,
          error: 'Category "Transfer" and "Trade" are reserved for investment records.'
        });
      }
      updates.category = effectiveType === 'investment'
        ? 'Investment'
        : (rawCategory || 'General');
    }

    if (req.body.wallet !== undefined) {
      const candidateWallet = normalizeWallet(sanitize(req.body.wallet));
      if (candidateWallet !== existing.wallet) {
        const walletCheck = await validateTargetWallet(req.userId, req.body.wallet);
        if (walletCheck.error) {
          return res.status(400).json({ success: false, error: walletCheck.error });
        }
        updates.wallet = walletCheck.wallet;
      }
    }

    if (req.body.date !== undefined) {
      const parsedDate = new Date(req.body.date);
      if (Number.isNaN(parsedDate.getTime())) {
        return res.status(400).json({ success: false, error: 'Invalid transaction date.' });
      }
      updates.date = parsedDate;
    }

    if (req.body.imageUrl !== undefined) {
      const nextImageUrl = req.body.imageUrl ? String(req.body.imageUrl).trim() : null;
      if (nextImageUrl !== existing.imageUrl && !isAllowedReceiptUrl(nextImageUrl, req.userId)) {
        return res.status(400).json({ success: false, error: 'Invalid receipt image URL.' });
      }
      updates.imageUrl = nextImageUrl;
    }

    if (req.body.amount !== undefined || updates.type !== undefined) {
      const baseAmount = req.body.amount !== undefined
        ? parseFiniteNumber(req.body.amount)
        : Math.abs(existing.amount);

      if (baseAmount === null || Math.abs(baseAmount) <= 0 || Math.abs(baseAmount) > MAX_MONEY_AMOUNT) {
        return res.status(400).json({
          success: false,
          error: 'Amount must be a valid number greater than 0 and within allowed limits.'
        });
      }
      updates.amount = normalizeAmountByType(baseAmount, effectiveType);
    }

    const updatedTransaction = await runWithOptionalTransaction(async (session) => {
      const opts = { returnDocument: 'after', runValidators: true };
      if (session) opts.session = session;

      const updated = await Transaction.findOneAndUpdate(
        { _id: req.params.id, userId: req.userId },
        updates,
        opts
      );

      if (updated && updated.type === 'investment') {
        const transferUpdates = {};
        if (updates.text !== undefined) transferUpdates.text = `Transfer to ${updated.text}`;
        if (updates.amount !== undefined) transferUpdates.amount = -Math.abs(updated.amount);
        if (updates.wallet !== undefined) transferUpdates.wallet = updated.wallet;
        if (updates.date !== undefined) transferUpdates.date = updated.date;

        if (Object.keys(transferUpdates).length > 0) {
          await Transaction.updateMany(
            { parentId: updated._id, userId: req.userId, category: 'Transfer' },
            { $set: transferUpdates },
            session ? { session } : undefined
          );
        }
      }

      return updated;
    });

    if (
      existing.imageUrl &&
      updates.imageUrl !== undefined &&
      existing.imageUrl !== updates.imageUrl
    ) {
      await deleteReceiptByUrl(existing.imageUrl, req.userId);
    }

    return res.status(200).json({ success: true, data: updatedTransaction });
  } catch (err) {
    if (err.name === 'ValidationError') {
      const messages = Object.values(err.errors).map((val) => val.message);
      return res.status(400).json({ success: false, error: messages.join(', ') });
    }
    console.error(err);
    return res.status(500).json({ success: false, error: 'Server Error' });
  }
};

module.exports = {
  getTransactions,
  createTransaction,
  deleteTransaction,
  updateTransaction
};