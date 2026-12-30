const mongoose = require('mongoose');

const WalletSchema = new mongoose.Schema({
  userId: {
    type: String,
    required: true,
    index: true
  },
  slug: {
    type: String,
    required: true,
    trim: true,
    lowercase: true
  },
  label: {
    type: String,
    required: true,
    trim: true
  },
  iconName: {
    type: String,
    enum: ['Home', 'User', 'Briefcase', 'Plane', 'Wallet'],
    default: 'Wallet'
  },
  color: {
    type: String,
    default: 'text-yellow-400'
  },
  bg: {
    type: String,
    default: 'bg-yellow-500/10'
  },
  isDefault: {
    type: Boolean,
    default: false
  },
  order: {
    type: Number,
    default: 10
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

WalletSchema.index({ userId: 1, slug: 1 }, { unique: true });

module.exports = mongoose.model('Wallet', WalletSchema);