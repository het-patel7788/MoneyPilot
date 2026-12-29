const mongoose = require('mongoose');
const Transaction = require('../models/Transaction');

const VALID_TYPES = new Set(['income', 'expense', 'investment']);

// Basic Sanitization (preserves apostrophes like "Domino's")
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
        queue.push(childId);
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

module.exports = {
  VALID_TYPES,
  sanitize,
  roundMoney,
  parseFiniteNumber,
  normalizeAmountByType,
  createDoc,
  runWithOptionalTransaction,
  getDescendantIds,
  buildHistorySnapshot,
  buildExitDetails
};