const mongoose = require('mongoose');
const Transaction = require('../models/Transaction');
const UserPreference = require('../models/UserPreference');
const { DEFAULT_CURRENCY } = require('../utils/currency');
const { isAllowedReceiptUrl, deleteReceiptByUrl } = require('../utils/cloudinary');
const {
  MAX_MONEY_AMOUNT,
  sanitize,
  roundMoney,
  parseFiniteNumber,
  createDoc,
  runWithOptionalTransaction,
  getDescendantIds,
  buildHistorySnapshot,
  buildExitDetails
} = require('../utils/transactionHelpers');

const getUserCurrency = async (userId, session) => {
  const query = UserPreference.findOne({ userId }).select('currency').lean();
  if (session) query.session(session);
  const pref = await query;
  return pref?.currency || DEFAULT_CURRENCY;
};

// GET SINGLE INVESTMENT FAMILY (For InvestmentDetails management hub)
const getInvestmentFamily = async (req, res) => {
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
};

// EXECUTE EXIT / ROLLOVER (OR 0 TOTAL-LOSS WRITE-OFF)
const withdrawInvestment = async (req, res) => {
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

    if (
      withdrawAmount > MAX_MONEY_AMOUNT ||
      remainingAmount > MAX_MONEY_AMOUNT ||
      totalValue > MAX_MONEY_AMOUNT
    ) {
      return res.status(400).json({ success: false, error: 'Amounts exceed the maximum allowed limit.' });
    }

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
      const userCurrency = await getUserCurrency(userId, session);

      const { text: exitText, exitOutcome, exitMeta } = buildExitDetails({
        parentText: original.text,
        principal: originalPrincipal,
        totalValue,
        withdrawAmount,
        remainingAmount,
        isWriteOff,
        currency: userCurrency
      });

      const createdIds = [];
      try {
        const tradeLog = await createDoc(
          {
            userId,
            text: exitText,
            amount: Math.abs(withdrawAmount),
            wallet: original.wallet,
            category: 'Trade',
            type: 'income',
            exitOutcome,
            exitMeta,
            date: new Date(),
            rootId: rootReference,
            parentId: original._id,
            imageUrl: null
          },
          session
        );
        createdIds.push(tradeLog._id);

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
};

// EDIT INITIAL INVESTMENT ENTRY (Safe metadata/transfer edits, or rollback exits if principal/date changes)
const editRootInvestment = async (req, res) => {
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
      if (parsedAmount === null || parsedAmount <= 0 || parsedAmount > MAX_MONEY_AMOUNT) {
        return res.status(400).json({
          success: false,
          error: 'Principal amount must be greater than 0 and within allowed limits.'
        });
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
      if (candidate !== rootTx.imageUrl && !isAllowedReceiptUrl(candidate, userId)) {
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
      await deleteReceiptByUrl(oldImageUrl, userId);
    }

    return res.status(200).json({ success: true, rolledBackCount });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, error: 'Server Error' });
  }
};

// EDIT ANY EXIT EVENT (Auto-adjusts active assets; rolls back newer exits + saves Previous History if editing an older exit)
const editExitEvent = async (req, res) => {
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

    if (totalValue > MAX_MONEY_AMOUNT || withdrawAmount > MAX_MONEY_AMOUNT) {
      return res.status(400).json({ success: false, error: 'Amounts exceed the maximum allowed limit.' });
    }

    if (withdrawAmount > totalValue) {
      return res.status(400).json({ success: false, error: 'Withdraw amount cannot exceed total current value.' });
    }

    const isWriteOff = totalValue === 0 && withdrawAmount === 0;
    if (!isWriteOff && withdrawAmount <= 0) {
      return res.status(400).json({
        success: false,
        error: 'Withdraw amount must be greater than 0 unless writing off at 0.'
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

      // Update trade log using user's active currency
      const userCurrency = await getUserCurrency(userId, session);
      const { text: newLogText, exitOutcome, exitMeta } = buildExitDetails({
        parentText: parentBucket.text,
        principal: Math.abs(parentBucket.amount),
        totalValue,
        withdrawAmount,
        remainingAmount,
        isWriteOff,
        currency: userCurrency
      });

      await Transaction.updateOne(
        { _id: exitTx._id, userId },
        {
          $set: {
            text: newLogText,
            amount: withdrawAmount,
            exitOutcome,
            exitMeta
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
};

// UNDO AN EXIT EVENT (Saves Previous History, deletes this exit + any newer steps, reopens parent bucket)
const undoExitEvent = async (req, res) => {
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
};

// DELETE ENTIRE INVESTMENT FAMILY (Root, Transfer, all Exits, all Rollovers + Cloudinary receipt)
const deleteInvestmentFamily = async (req, res) => {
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
      await Promise.allSettled(receiptUrls.map((url) => deleteReceiptByUrl(url, userId)));
    }

    return res.status(200).json({ success: true });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, error: 'Server Error' });
  }
};

module.exports = {
  getInvestmentFamily,
  withdrawInvestment,
  editRootInvestment,
  editExitEvent,
  undoExitEvent,
  deleteInvestmentFamily
};