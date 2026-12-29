const mongoose = require('mongoose');
const Transaction = require('../models/Transaction');
const { normalizeWallet } = require('../utils/wallet');
const { isAllowedReceiptUrl, deleteReceiptByUrl } = require('../utils/cloudinary');
const {
  VALID_TYPES,
  sanitize,
  parseFiniteNumber,
  normalizeAmountByType,
  createDoc,
  runWithOptionalTransaction
} = require('../utils/transactionHelpers');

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

    if (!isAllowedReceiptUrl(imageUrl)) {
      return res.status(400).json({ success: false, error: 'Invalid receipt image URL.' });
    }

    const type = typeof req.body.type === 'string' ? req.body.type.trim().toLowerCase() : 'expense';
    if (!VALID_TYPES.has(type)) {
      return res.status(400).json({ success: false, error: 'Invalid transaction type.' });
    }

    const parsedAmount = parseFiniteNumber(req.body.amount);
    if (parsedAmount === null || Math.abs(parsedAmount) <= 0) {
      return res.status(400).json({ success: false, error: 'Amount must be a valid number greater than 0.' });
    }

    const normalizedAmount = normalizeAmountByType(parsedAmount, type);
    const text = sanitize(req.body.text) || 'Untitled Transaction';
    const category = type === 'investment' ? 'Investment' : (sanitize(req.body.category) || 'General');
    const wallet = normalizeWallet(sanitize(req.body.wallet));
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
      const hasChildInvestment = await Transaction.findOne({
        parentId: transaction._id,
        userId: req.userId,
        type: 'investment'
      });

      if (hasChildInvestment) {
        return res.status(400).json({
          success: false,
          error: 'Cannot delete: This investment has a rollover history. Manage it from Investment Details.'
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
      await Promise.allSettled(receiptUrls.map(deleteReceiptByUrl));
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
      updates.category = effectiveType === 'investment'
        ? 'Investment'
        : (sanitize(req.body.category) || 'General');
    }

    if (req.body.wallet !== undefined) {
      updates.wallet = normalizeWallet(sanitize(req.body.wallet));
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
      if (!isAllowedReceiptUrl(nextImageUrl)) {
        return res.status(400).json({ success: false, error: 'Invalid receipt image URL.' });
      }
      updates.imageUrl = nextImageUrl;
    }

    if (req.body.amount !== undefined || updates.type !== undefined) {
      const baseAmount = req.body.amount !== undefined
        ? parseFiniteNumber(req.body.amount)
        : Math.abs(existing.amount);

      if (baseAmount === null || Math.abs(baseAmount) <= 0) {
        return res.status(400).json({ success: false, error: 'Amount must be a valid number greater than 0.' });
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
      await deleteReceiptByUrl(existing.imageUrl);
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