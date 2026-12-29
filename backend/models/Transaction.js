const mongoose = require('mongoose');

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