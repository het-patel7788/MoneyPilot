const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { requireApiAuth } = require('../middleware/auth');
const Transaction = require('../models/Transaction');
const { normalizeWallet } = require('../utils/wallet');
const { isAllowedReceiptUrl, deleteReceiptByUrl } = require('../utils/cloudinary');

const VALID_TYPES = new Set(['income', 'expense', 'investment']);

// Helper: Basic Sanitization (preserves apostrophes like "Domino's")
const sanitize = (str) => {
  if (typeof str !== 'string') return '';
  return str.trim().replace(/[<>"`]/g, '').substring(0, 200);
};

const roundMoney = (val) => Math.round(val * 100) / 100;

const parseFiniteNumber = (val) => {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
};

const normalizeAmountByType = (rawAmount, type) => {
  const abs = roundMoney(Math.abs(rawAmount));
  if (type === 'expense') return -abs;
  return abs;
};

const createDoc = async (doc, session) => {
  if (session) {
    const [created] = await Transaction.create([doc], { session });
    return created;
  }
  return Transaction.create(doc);
};

// Runs inside a MongoDB transaction on Atlas / replica sets,
// and falls back gracefully if running against standalone local MongoDB
const runWithOptionalTransaction = async (fn) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } catch (err) {
    const isStandaloneTxError =
      err?.code === 20 ||
      err?.codeName === 'IllegalOperation' ||
      (typeof err?.message === 'string' &&
        err.message.includes('Transaction numbers are only allowed on a replica set'));

    if (isStandaloneTxError) {
      return await fn(null);
    }
    throw err;
  } finally {
    await session.endSession();
  }
};

// ==========================================
// 1. STANDARD ROUTES (SECURED)
// ==========================================

// GET ALL TRANSACTIONS (Only for the logged-in user)
router.get('/', requireApiAuth, async (req, res) => {
  try {
    const userId = req.userId;

    // Find transactions ONLY for this user
    const transactions = await Transaction.find({ userId }).sort({ date: -1, createdAt: -1 });

    return res.status(200).json({ success: true, count: transactions.length, data: transactions });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, error: 'Server Error' });
  }
});

// GET SINGLE INVESTMENT FAMILY (For InvestmentDetails timeline)
router.get('/family/:id', requireApiAuth, async (req, res) => {
  try {
    const userId = req.userId;
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, error: 'Invalid ID format' });
    }

    const clickedTx = await Transaction.findOne({ _id: id, userId });
    if (!clickedTx) {
      return res.status(404).json({ success: false, error: 'Investment not found or unauthorized' });
    }

    const trueRootId = clickedTx.rootId || clickedTx._id;
    const family = await Transaction.find({
      userId,
      $or: [{ _id: trueRootId }, { rootId: trueRootId }]
    }).sort({ createdAt: 1, _id: 1 });

    return res.status(200).json({
      success: true,
      rootId: trueRootId,
      data: family
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, error: 'Server Error' });
  }
});

// CREATE TRANSACTION (Stamped with User ID)
router.post('/', requireApiAuth, async (req, res) => {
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
});

// DELETE TRANSACTION (Only if you own it)
router.delete('/:id', requireApiAuth, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, error: 'Invalid ID format' });
    }

    // Find transaction AND verify ownership
    const transaction = await Transaction.findOne({ _id: req.params.id, userId: req.userId });

    if (!transaction) {
      return res.status(404).json({ success: false, error: 'Not found or unauthorized' });
    }

    // Protect auto-generated linked accounting entries
    if (transaction.category === 'Transfer' || transaction.category === 'Trade') {
      return res.status(400).json({
        success: false,
        error: 'Linked investment transfers and trade exits cannot be deleted directly.'
      });
    }

    // --- 1. SMART SAFETY CHECK (Covers multi-step rollover chains of any length) ---
    if (transaction.type === 'investment') {
      const hasChildInvestment = await Transaction.findOne({
        parentId: transaction._id,
        userId: req.userId,
        type: 'investment'
      });

      if (hasChildInvestment) {
        return res.status(400).json({
          success: false,
          error: 'Cannot delete: This investment has a rollover history. Delete the newest record first.'
        });
      }
    }

    // Collect receipt URLs to clean up after DB deletion succeeds
    const childReceipts = await Transaction.find({
      parentId: transaction._id,
      userId: req.userId,
      imageUrl: { $ne: null }
    }).select('imageUrl');

    const receiptUrls = [
      transaction.imageUrl,
      ...childReceipts.map((doc) => doc.imageUrl)
    ].filter(Boolean);

    // --- 2. BULLETPROOF CLEANUP + DELETE MAIN RECORD ---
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
});

// UPDATE TRANSACTION (Only if you own it)
router.put('/:id', requireApiAuth, async (req, res) => {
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
        error: 'Closed investments cannot be edited.'
      });
    }

    const updates = {};

    // Allow switching between income and expense, but never into/out of investment on an existing record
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

    // Always enforce the correct sign whenever amount OR type changes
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
      const opts = { new: true, runValidators: true };
      if (session) opts.session = session;

      const updated = await Transaction.findOneAndUpdate(
        { _id: req.params.id, userId: req.userId },
        updates,
        opts
      );

      // Keep linked Transfer expense in sync if this is an investment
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

    // Clean up replaced/removed receipt image from Cloudinary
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
});

// ==========================================
// 2. THE EXIT LOGIC (SECURED & ATOMIC)
// ==========================================

router.post('/withdraw', requireApiAuth, async (req, res) => {
  try {
    const userId = req.userId;
    const { originalId } = req.body;

    // VALIDATION
    if (!originalId || !mongoose.Types.ObjectId.isValid(originalId)) {
      return res.status(400).json({ success: false, error: 'Invalid Investment ID' });
    }

    const rawWithdraw = parseFiniteNumber(req.body.withdrawAmount);
    const rawRemaining = parseFiniteNumber(req.body.remainingAmount);
    const rawTotal = parseFiniteNumber(req.body.totalValue);

    if (rawWithdraw === null || rawRemaining === null || rawTotal === null) {
      return res.status(400).json({ success: false, error: 'All withdrawal amounts must be valid numbers.' });
    }

    const withdrawAmount = roundMoney(rawWithdraw);
    const remainingAmount = roundMoney(rawRemaining);
    const totalValue = roundMoney(rawTotal);

    if (withdrawAmount <= 0 || remainingAmount < 0 || totalValue <= 0) {
      return res.status(400).json({
        success: false,
        error: 'Withdraw amount and total value must be greater than 0, and remaining cannot be negative.'
      });
    }

    if (Math.abs((withdrawAmount + remainingAmount) - totalValue) > 0.01) {
      return res.status(400).json({ success: false, error: 'Math Error: Withdraw + Remaining must equal Total' });
    }

    await runWithOptionalTransaction(async (session) => {
      const findQuery = Transaction.findOne({ _id: originalId, userId });
      if (session) findQuery.session(session);
      const existing = await findQuery;

      if (!existing) {
        const err = new Error('Investment not found or unauthorized');
        err.statusCode = 404;
        throw err;
      }

      if (existing.type !== 'investment') {
        const err = new Error('Only investment transactions can be withdrawn.');
        err.statusCode = 400;
        throw err;
      }

      if (existing.status === 'closed') {
        const err = new Error('Transaction Failed: This investment is already closed.');
        err.statusCode = 400;
        throw err;
      }

      // Atomically close the active bucket first to block concurrent double-submissions
      const lockOpts = { new: true };
      if (session) lockOpts.session = session;
      const original = await Transaction.findOneAndUpdate(
        { _id: originalId, userId, type: 'investment', status: 'active' },
        { $set: { status: 'closed', currentValue: totalValue } },
        lockOpts
      );

      if (!original) {
        const err = new Error('Transaction Failed: This investment is already closed.');
        err.statusCode = 400;
        throw err;
      }

      const rootReference = original.rootId || original._id;
      const originalPrincipal = Math.abs(original.amount);
      const isLoss = totalValue < originalPrincipal;
      const exitOutcome = isLoss ? 'loss' : (totalValue > originalPrincipal ? 'profit' : 'neutral');

      const valStory = `($${Math.round(originalPrincipal)} ➔ $${Math.round(totalValue)})`;

      let splitStory = '';
      if (remainingAmount > 0) {
        splitStory = ` • Cash: $${Math.round(withdrawAmount)} | Active: $${Math.round(remainingAmount)}`;
      } else {
        splitStory = ` • Cash Out: $${Math.round(withdrawAmount)}`;
      }

      const logText = `${original.text} ${valStory}${splitStory}`;

      let label = 'Strategy Exit';
      if (remainingAmount > 0) label = 'Strategy Yield';
      if (isLoss) label = 'Strategy Loss';

      const createdIds = [];
      try {
        // --- 3. CREATE LOG (With userId) ---
        const tradeLog = await createDoc(
          {
            userId,
            text: `${label}: ${logText}`,
            amount: Math.abs(withdrawAmount),
            wallet: original.wallet,
            category: 'Trade',
            type: 'income',
            exitOutcome,
            date: new Date(),
            rootId: rootReference,
            parentId: original._id,
            imageUrl: null
          },
          session
        );
        createdIds.push(tradeLog._id);

        // --- 4. CREATE ROLLOVER (With userId) ---
        if (remainingAmount > 0) {
          const newText = original.text.includes('(Cont.)') ? original.text : `${original.text} (Cont.)`;

          const rolloverDoc = await createDoc(
            {
              userId,
              text: newText,
              amount: Math.abs(remainingAmount),
              wallet: original.wallet,
              category: 'Investment',
              type: 'investment',
              status: 'active',
              parentId: original._id,
              rootId: rootReference,
              imageUrl: null,
              date: original.date
            },
            session
          );
          createdIds.push(rolloverDoc._id);
        }
      } catch (innerErr) {
        // Manual rollback if running without a MongoDB replica-set transaction
        if (!session) {
          if (createdIds.length > 0) {
            await Transaction.deleteMany({ _id: { $in: createdIds }, userId });
          }
          await Transaction.updateOne(
            { _id: original._id, userId },
            { $set: { status: 'active', currentValue: existing.currentValue || 0 } }
          );
        }
        throw innerErr;
      }
    });

    return res.status(200).json({ success: true });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, error: err.message });
    }
    console.error(err);
    return res.status(500).json({ success: false, error: 'Server Error' });
  }
});

module.exports = router;