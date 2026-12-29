const mongoose = require('mongoose');

const ExitMetaSchema = new mongoose.Schema(
  {
    label: { type: String, default: 'Strategy Exit' },
    assetName: { type: String, default: '' },
    principal: { type: Number, default: 0 },
    totalValue: { type: Number, default: 0 },
    withdrawAmount: { type: Number, default: 0 },
    remainingAmount: { type: Number, default: 0 },
    isWriteOff: { type: Boolean, default: false }
  },
  { _id: false }
);

const HistorySnapshotSchema = new mongoose.Schema(
  {
    eventType: {
      type: String,
      enum: ['root', 'exit', 'active'],
      required: true
    },
    text: {
      type: String,
      required: true
    },
    amount: {
      type: Number,
      required: true
    },
    currentValue: {
      type: Number,
      default: 0
    },
    date: {
      type: Date,
      default: Date.now
    },
    exitOutcome: {
      type: String,
      enum: ['profit', 'loss', 'neutral', null],
      default: null
    },
    exitMeta: {
      type: ExitMetaSchema,
      default: null
    },
    status: {
      type: String,
      enum: ['active', 'closed'],
      default: 'active'
    },
    category: {
      type: String,
      default: 'General'
    }
  },
  { _id: false }
);

const TransactionSchema = new mongoose.Schema({
  userId: {
    type: String,
    required: true,
    index: true
  },
  text: {
    type: String,
    trim: true,
    required: [true, 'Please add some text']
  },
  amount: {
    type: Number,
    required: [true, 'Please add a positive or negative number']
  },
  wallet: {
    type: String,
    required: true,
    trim: true,
    lowercase: true,
    default: 'personal'
  },
  category: {
    type: String,
    default: 'General'
  },
  date: {
    type: Date,
    default: Date.now
  },
  type: {
    type: String,
    enum: ['income', 'expense', 'investment'],
    default: 'expense'
  },
  status: {
    type: String,
    enum: ['active', 'closed'],
    default: 'active'
  },
  exitOutcome: {
    type: String,
    enum: ['profit', 'loss', 'neutral', null],
    default: null
  },
  exitMeta: {
    type: ExitMetaSchema,
    default: null
  },
  currentValue: {
    type: Number,
    default: 0
  },
  parentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Transaction',
    default: null
  },
  rootId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Transaction',
    default: null
  },
  imageUrl: {
    type: String,
    required: false
  },
  // 1-slot read-only backup captured on the root investment before a rollback
  previousHistory: {
    type: [HistorySnapshotSchema],
    default: []
  },
  previousHistorySavedAt: {
    type: Date,
    default: null
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

TransactionSchema.index({ userId: 1, wallet: 1, type: 1 });
TransactionSchema.index({ userId: 1, date: -1, createdAt: -1 });
TransactionSchema.index({ userId: 1, parentId: 1 });
TransactionSchema.index({ userId: 1, rootId: 1 });

module.exports = mongoose.model('Transaction', TransactionSchema);