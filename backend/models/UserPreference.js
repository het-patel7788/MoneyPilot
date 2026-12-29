const mongoose = require('mongoose');
const { CURRENCY_CODES, DEFAULT_CURRENCY } = require('../utils/currency');

const UserPreferenceSchema = new mongoose.Schema(
  {
    userId: {
      type: String,
      required: true,
      unique: true,
      index: true
    },
    currency: {
      type: String,
      enum: CURRENCY_CODES,
      default: DEFAULT_CURRENCY
    },
    hasSetCurrency: {
      type: Boolean,
      default: false
    }
  },
  { timestamps: true }
);

module.exports = mongoose.model('UserPreference', UserPreferenceSchema);