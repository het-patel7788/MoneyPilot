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

// Traverse all descendants below startNodeId in a loaded family array
const getDescendantIds = (family, startNodeId) => {
  const targetStart = startNodeId.toString();
  const childrenByParent = new Map();

  family.forEach((doc) => {
    if (!doc.parentId) return;
    const pId = doc.parentId.toString();
    if (!childrenByParent.has(pId)) {
      childrenByParent.set(pId, []);
    }
    childrenByParent.get(pId).push(doc._id);
  });

  const visited = [];
  const queue = [targetStart];
  const seen = new Set([targetStart]);

  while (queue.length > 0) {
    const current = queue.shift();
    const children = childrenByParent.get(current) || [];
    for (const childId of children) {
      const childStr = childId.toString();
      if (!seen.has(childStr)) {
        seen.add(childStr);
        visited.push(childId);
        queue.push(childStr);
      }
    }
  }

  return visited;
};

// Build a clean read-only timeline snapshot before a rollback
const buildHistorySnapshot = (family) => {
  const sorted = [...family].sort((a, b) => {
    const tA = new Date(a.createdAt || a.date).getTime();
    const tB = new Date(b.createdAt || b.date).getTime();
    if (tA !== tB) return tA - tB;
    return a._id.toString() < b._id.toString() ? -1 : 1;
  });

  const byId = new Map(sorted.map((d) => [d._id.toString(), d]));
  const rootTx = sorted.find((d) => !d.parentId && d.type === 'investment') || sorted[0];
  const snapshot = [];

  if (rootTx) {
    snapshot.push({
      eventType: 'root',
      text: rootTx.text,
      amount: Math.abs(rootTx.amount),
      currentValue: rootTx.currentValue || 0,
      date: rootTx.date || rootTx.createdAt,
      exitOutcome: null,
      status: rootTx.status || 'active',
      category: rootTx.category || 'Investment'
    });
  }

  sorted.forEach((doc) => {
    if (doc.category === 'Trade' || doc.type === 'income') {
      const parentBucket = doc.parentId ? byId.get(doc.parentId.toString()) : null;
      snapshot.push({
        eventType: 'exit',
        text: doc.text,
        amount: Math.abs(doc.amount),
        currentValue: parentBucket ? (parentBucket.currentValue || 0) : 0,
        date: doc.date || doc.createdAt,
        exitOutcome: doc.exitOutcome || (doc.text && doc.text.includes('Strategy Loss') ? 'loss' : 'profit'),
        status: 'closed',
        category: 'Trade'
      });
    }
  });

  const activeRollover = sorted.find(
    (doc) =>
      doc.type === 'investment' &&
      doc.status !== 'closed' &&
      (!rootTx || doc._id.toString() !== rootTx._id.toString())
  );

  if (activeRollover) {
    snapshot.push({
      eventType: 'active',
      text: activeRollover.text,
      amount: Math.abs(activeRollover.amount),
      currentValue: activeRollover.currentValue || 0,
      date: activeRollover.date || activeRollover.createdAt,
      exitOutcome: null,
      status: 'active',
      category: 'Investment'
    });
  }

  return snapshot;
};

// Build consistent exit text, label, and outcome
const buildExitDetails = ({ parentText, principal, totalValue, withdrawAmount, remainingAmount, isWriteOff }) => {
  const isLoss = totalValue < principal;
  const exitOutcome = isLoss ? 'loss' : (totalValue > principal ? 'profit' : 'neutral');

  const valStory = `($${Math.round(principal)} ➔ $${Math.round(totalValue)})`;

  let splitStory = '';
  if (isWriteOff || (totalValue === 0 && withdrawAmount === 0 && remainingAmount === 0)) {
    splitStory = ' • Written Off (100% Loss)';
  } else if (remainingAmount > 0) {
    splitStory = ` • Cash: $${Math.round(withdrawAmount)} | Active: $${Math.round(remainingAmount)}`;
  } else {
    splitStory = ` • Cash Out: $${Math.round(withdrawAmount)}`;
  }

  let label = 'Strategy Exit';
  if (remainingAmount > 0) label = 'Strategy Yield';
  if (isLoss) label = 'Strategy Loss';

  return {
    text: `${label}: ${parentText} ${valStory}${splitStory}`,
    exitOutcome
  };
};

// ==========================================
// 1. STANDARD ROUTES (SECURED)
// ==========================================

// GET ALL TRANSACTIONS (Only for the logged-in user)
router.get('/', requireApiAuth, async (req, res) => {
  try {
    const userId = req.userId;
    const transactions = await Transaction.find({ userId }).sort({ date: -1, createdAt: -1 });

    return res.status(200).json({ success: true, count: transactions.length, data: transactions });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, error: 'Server Error' });
  }
});

// GET SINGLE INVESTMENT FAMILY (For InvestmentDetails management hub)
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

    const rootDoc = family.find((d) => d._id.toString() === trueRootId.toString()) || family[0];
    const hasTransfer = family.some(
      (d) => d.category === 'Transfer' && d.parentId && d.parentId.toString() === trueRootId.toString()
    );

    return res.status(200).json({
      success: true,
      rootId: trueRootId,
      root: rootDoc || null,
      hasTransfer,
      previousHistory: rootDoc?.previousHistory || [],
      previousHistorySavedAt: rootDoc?.previousHistorySavedAt || null,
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

// ==========================================
// 2. INVESTMENT LIFECYCLE & EXIT ENGINE
// ==========================================

// EXECUTE EXIT / ROLLOVER (OR $0 TOTAL-LOSS WRITE-OFF)
router.post('/withdraw', requireApiAuth, async (req, res) => {
  try {
    const userId = req.userId;
    const { originalId } = req.body;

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
    const isWriteOff =
      req.body.isWriteOff === true &&
      totalValue === 0 &&
      withdrawAmount === 0 &&
      remainingAmount === 0;

    if (!isWriteOff && (withdrawAmount <= 0 || remainingAmount < 0 || totalValue <= 0)) {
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
      const lockOpts = { returnDocument: 'after' };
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

      const { text: exitText, exitOutcome } = buildExitDetails({
        parentText: original.text,
        principal: originalPrincipal,
        totalValue,
        withdrawAmount,
        remainingAmount,
        isWriteOff
      });

      const createdIds = [];
      try {
        // CREATE EXIT LOG (also logs $0 write-off so timeline & archive show 100% loss)
        const tradeLog = await createDoc(
          {
            userId,
            text: exitText,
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

        // CREATE ROLLOVER (when remainingAmount > 0)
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

// EDIT INITIAL INVESTMENT ENTRY (Safe metadata/transfer edits, or rollback exits if principal/date changes)
router.put('/investment/:rootId/root', requireApiAuth, async (req, res) => {
  try {
    const userId = req.userId;
    const { rootId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(rootId)) {
      return res.status(400).json({ success: false, error: 'Invalid Investment ID' });
    }

    const rootTx = await Transaction.findOne({ _id: rootId, userId, type: 'investment', parentId: null });
    if (!rootTx) {
      return res.status(404).json({ success: false, error: 'Investment not found or unauthorized' });
    }

    const newText = req.body.text !== undefined ? (sanitize(req.body.text) || rootTx.text) : rootTx.text;

    let newAmount = Math.abs(rootTx.amount);
    if (req.body.amount !== undefined) {
      const parsedAmount = parseFiniteNumber(req.body.amount);
      if (parsedAmount === null || parsedAmount <= 0) {
        return res.status(400).json({ success: false, error: 'Principal amount must be greater than 0.' });
      }
      newAmount = roundMoney(Math.abs(parsedAmount));
    }

    let newDate = rootTx.date;
    let dateChanged = false;
    if (req.body.date !== undefined && req.body.date !== null && req.body.date !== '') {
      const parsedDate = new Date(req.body.date);
      if (Number.isNaN(parsedDate.getTime())) {
        return res.status(400).json({ success: false, error: 'Invalid transaction date.' });
      }
      const oldIsoDay = new Date(rootTx.date).toISOString().slice(0, 10);
      const newIsoDay = parsedDate.toISOString().slice(0, 10);
      if (oldIsoDay !== newIsoDay) {
        dateChanged = true;
        newDate = parsedDate;
      }
    }

    let newImageUrl = rootTx.imageUrl;
    if (req.body.imageUrl !== undefined) {
      const candidate = req.body.imageUrl ? String(req.body.imageUrl).trim() : null;
      if (!isAllowedReceiptUrl(candidate)) {
        return res.status(400).json({ success: false, error: 'Invalid receipt image URL.' });
      }
      newImageUrl = candidate;
    }

    const amountChanged = Math.abs(newAmount - Math.abs(rootTx.amount)) > 0.001;
    const oldImageUrl = rootTx.imageUrl;
    let rolledBackCount = 0;

    await runWithOptionalTransaction(async (session) => {
      const opts = session ? { session } : undefined;
      const familyQuery = Transaction.find({
        userId,
        $or: [{ _id: rootTx._id }, { rootId: rootTx._id }]
      }).sort({ createdAt: 1, _id: 1 });
      if (session) familyQuery.session(session);
      const family = await familyQuery;

      const existingTransfer = family.find(
        (d) => d.category === 'Transfer' && d.parentId && d.parentId.toString() === rootTx._id.toString()
      );
      const descendantNonTransfer = family.filter(
        (d) => d._id.toString() !== rootTx._id.toString() && d.category !== 'Transfer'
      );

      const hasExits = descendantNonTransfer.length > 0;
      const needsRollback = hasExits && (amountChanged || dateChanged);
      const wantsTransfer =
        req.body.deductFromWallet !== undefined ? Boolean(req.body.deductFromWallet) : Boolean(existingTransfer);

      const rootUpdates = {
        text: newText,
        amount: newAmount,
        date: newDate,
        imageUrl: newImageUrl
      };

      if (needsRollback) {
        const snapshot = buildHistorySnapshot(family);
        rootUpdates.previousHistory = snapshot;
        rootUpdates.previousHistorySavedAt = new Date();
        rootUpdates.status = 'active';
        rootUpdates.currentValue = 0;

        const idsToDelete = descendantNonTransfer.map((d) => d._id);
        await Transaction.deleteMany({ _id: { $in: idsToDelete }, userId }, opts);
        rolledBackCount = idsToDelete.length;
      }

      await Transaction.updateOne({ _id: rootTx._id, userId }, { $set: rootUpdates }, opts);

      // Keep Inside/Outside Money Transfer record in sync
      if (wantsTransfer && existingTransfer) {
        await Transaction.updateOne(
          { _id: existingTransfer._id, userId },
          {
            $set: {
              text: `Transfer to ${newText}`,
              amount: -Math.abs(newAmount),
              date: newDate
            }
          },
          opts
        );
      } else if (wantsTransfer && !existingTransfer) {
        await createDoc(
          {
            userId,
            text: `Transfer to ${newText}`,
            amount: -Math.abs(newAmount),
            type: 'expense',
            category: 'Transfer',
            wallet: rootTx.wallet,
            date: newDate,
            parentId: rootTx._id,
            rootId: rootTx._id
          },
          session
        );
      } else if (!wantsTransfer && existingTransfer) {
        await Transaction.deleteOne({ _id: existingTransfer._id, userId }, opts);
      }
    });

    if (oldImageUrl && oldImageUrl !== newImageUrl) {
      await deleteReceiptByUrl(oldImageUrl);
    }

    return res.status(200).json({ success: true, rolledBackCount });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, error: 'Server Error' });
  }
});

// EDIT ANY EXIT EVENT (Auto-adjusts active assets; rolls back newer exits + saves Previous History if editing an older exit)
router.put('/investment/:exitId/exit', requireApiAuth, async (req, res) => {
  try {
    const userId = req.userId;
    const { exitId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(exitId)) {
      return res.status(400).json({ success: false, error: 'Invalid Exit ID' });
    }

    const rawTotal = parseFiniteNumber(req.body.totalValue);
    const rawWithdraw = parseFiniteNumber(req.body.withdrawAmount);

    if (rawTotal === null || rawWithdraw === null) {
      return res.status(400).json({ success: false, error: 'Total value and withdraw amount must be valid numbers.' });
    }

    const totalValue = roundMoney(rawTotal);
    const withdrawAmount = roundMoney(rawWithdraw);

    if (totalValue < 0 || withdrawAmount < 0) {
      return res.status(400).json({ success: false, error: 'Amounts cannot be negative.' });
    }

    if (withdrawAmount > totalValue) {
      return res.status(400).json({ success: false, error: 'Withdraw amount cannot exceed total current value.' });
    }

    const isWriteOff = totalValue === 0 && withdrawAmount === 0;
    if (!isWriteOff && withdrawAmount <= 0) {
      return res.status(400).json({
        success: false,
        error: 'Withdraw amount must be greater than 0 unless writing off at $0.'
      });
    }

    const remainingAmount = roundMoney(Math.max(0, totalValue - withdrawAmount));
    let rolledBackCount = 0;

    await runWithOptionalTransaction(async (session) => {
      const opts = session ? { session } : undefined;
      const exitQuery = Transaction.findOne({ _id: exitId, userId, category: 'Trade', type: 'income' });
      if (session) exitQuery.session(session);
      const exitTx = await exitQuery;

      if (!exitTx) {
        const err = new Error('Exit event not found or unauthorized');
        err.statusCode = 404;
        throw err;
      }

      const rootId = exitTx.rootId || exitTx.parentId;
      const familyQuery = Transaction.find({
        userId,
        $or: [{ _id: rootId }, { rootId }]
      }).sort({ createdAt: 1, _id: 1 });
      if (session) familyQuery.session(session);
      const family = await familyQuery;

      const rootTx = family.find((d) => d._id.toString() === rootId.toString());
      const parentBucket = family.find((d) => exitTx.parentId && d._id.toString() === exitTx.parentId.toString());

      if (!rootTx || !parentBucket) {
        const err = new Error('Parent investment record could not be found.');
        err.statusCode = 404;
        throw err;
      }

      const siblingRollover = family.find(
        (d) =>
          d.type === 'investment' &&
          d.parentId &&
          d.parentId.toString() === parentBucket._id.toString()
      );

      const newerDescendantIds = siblingRollover ? getDescendantIds(family, siblingRollover._id) : [];

      // Only snapshot & rollback when editing an older exit that has newer events above it
      if (newerDescendantIds.length > 0) {
        const snapshot = buildHistorySnapshot(family);
        await Transaction.updateOne(
          { _id: rootTx._id, userId },
          {
            $set: {
              previousHistory: snapshot,
              previousHistorySavedAt: new Date()
            }
          },
          opts
        );

        await Transaction.deleteMany({ _id: { $in: newerDescendantIds }, userId }, opts);
        rolledBackCount = newerDescendantIds.length;
      }

      // Update parent bucket's valuation at exit
      await Transaction.updateOne(
        { _id: parentBucket._id, userId },
        { $set: { status: 'closed', currentValue: totalValue } },
        opts
      );

      // Update trade log
      const { text: newLogText, exitOutcome } = buildExitDetails({
        parentText: parentBucket.text,
        principal: Math.abs(parentBucket.amount),
        totalValue,
        withdrawAmount,
        remainingAmount,
        isWriteOff
      });

      await Transaction.updateOne(
        { _id: exitTx._id, userId },
        {
          $set: {
            text: newLogText,
            amount: withdrawAmount,
            exitOutcome
          }
        },
        opts
      );

      // Handle all 3 rollover transitions: Partial->Partial, Partial->Full, Full->Partial
      if (remainingAmount > 0) {
        const rolloverText = parentBucket.text.includes('(Cont.)')
          ? parentBucket.text
          : `${parentBucket.text} (Cont.)`;

        if (siblingRollover) {
          await Transaction.updateOne(
            { _id: siblingRollover._id, userId },
            {
              $set: {
                text: rolloverText,
                amount: remainingAmount,
                status: 'active',
                currentValue: 0
              }
            },
            opts
          );
        } else {
          await createDoc(
            {
              userId,
              text: rolloverText,
              amount: remainingAmount,
              wallet: parentBucket.wallet,
              category: 'Investment',
              type: 'investment',
              status: 'active',
              parentId: parentBucket._id,
              rootId: rootTx._id,
              imageUrl: null,
              date: parentBucket.date
            },
            session
          );
        }
      } else if (siblingRollover) {
        await Transaction.deleteOne({ _id: siblingRollover._id, userId }, opts);
      }
    });

    return res.status(200).json({ success: true, rolledBackCount });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, error: err.message });
    }
    console.error(err);
    return res.status(500).json({ success: false, error: 'Server Error' });
  }
});

// UNDO AN EXIT EVENT (Saves Previous History, deletes this exit + any newer steps, reopens parent bucket)
router.post('/investment/:exitId/undo', requireApiAuth, async (req, res) => {
  try {
    const userId = req.userId;
    const { exitId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(exitId)) {
      return res.status(400).json({ success: false, error: 'Invalid Exit ID' });
    }

    let deletedCount = 0;

    await runWithOptionalTransaction(async (session) => {
      const opts = session ? { session } : undefined;
      const exitQuery = Transaction.findOne({ _id: exitId, userId, category: 'Trade', type: 'income' });
      if (session) exitQuery.session(session);
      const exitTx = await exitQuery;

      if (!exitTx) {
        const err = new Error('Exit event not found or unauthorized');
        err.statusCode = 404;
        throw err;
      }

      const rootId = exitTx.rootId || exitTx.parentId;
      const familyQuery = Transaction.find({
        userId,
        $or: [{ _id: rootId }, { rootId }]
      }).sort({ createdAt: 1, _id: 1 });
      if (session) familyQuery.session(session);
      const family = await familyQuery;

      const rootTx = family.find((d) => d._id.toString() === rootId.toString());
      const parentBucket = family.find((d) => exitTx.parentId && d._id.toString() === exitTx.parentId.toString());

      if (!rootTx || !parentBucket) {
        const err = new Error('Parent investment record could not be found.');
        err.statusCode = 404;
        throw err;
      }

      const siblingRollover = family.find(
        (d) =>
          d.type === 'investment' &&
          d.parentId &&
          d.parentId.toString() === parentBucket._id.toString()
      );

      const idsToDelete = [exitTx._id];
      if (siblingRollover) {
        idsToDelete.push(siblingRollover._id);
        idsToDelete.push(...getDescendantIds(family, siblingRollover._id));
      }

      // Save full current timeline to root's 1-slot Previous History backup
      const snapshot = buildHistorySnapshot(family);
      await Transaction.updateOne(
        { _id: rootTx._id, userId },
        {
          $set: {
            previousHistory: snapshot,
            previousHistorySavedAt: new Date()
          }
        },
        opts
      );

      await Transaction.deleteMany({ _id: { $in: idsToDelete }, userId }, opts);
      deletedCount = idsToDelete.length;

      // Reopen parent bucket as active
      await Transaction.updateOne(
        { _id: parentBucket._id, userId },
        { $set: { status: 'active', currentValue: 0 } },
        opts
      );
    });

    return res.status(200).json({ success: true, deletedCount });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, error: err.message });
    }
    console.error(err);
    return res.status(500).json({ success: false, error: 'Server Error' });
  }
});

// DELETE ENTIRE INVESTMENT FAMILY (Root, Transfer, all Exits, all Rollovers + Cloudinary receipt)
router.delete('/investment/:rootId/family', requireApiAuth, async (req, res) => {
  try {
    const userId = req.userId;
    const { rootId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(rootId)) {
      return res.status(400).json({ success: false, error: 'Invalid Investment ID' });
    }

    const rootTx = await Transaction.findOne({ _id: rootId, userId, type: 'investment', parentId: null });
    if (!rootTx) {
      return res.status(404).json({ success: false, error: 'Investment not found or unauthorized' });
    }

    const familyDocs = await Transaction.find({
      userId,
      $or: [{ _id: rootTx._id }, { rootId: rootTx._id }]
    }).select('imageUrl');

    const receiptUrls = familyDocs.map((d) => d.imageUrl).filter(Boolean);

    await runWithOptionalTransaction(async (session) => {
      const opts = session ? { session } : undefined;
      await Transaction.deleteMany(
        { userId, $or: [{ _id: rootTx._id }, { rootId: rootTx._id }] },
        opts
      );
    });

    if (receiptUrls.length > 0) {
      await Promise.allSettled(receiptUrls.map(deleteReceiptByUrl));
    }

    return res.status(200).json({ success: true });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, error: 'Server Error' });
  }
});

// ==========================================
// 3. SINGLE RECORD DELETE & UPDATE (NON-LINKED)
// ==========================================

// DELETE TRANSACTION (Only if you own it)
router.delete('/:id', requireApiAuth, async (req, res) => {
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
});

module.exports = router;