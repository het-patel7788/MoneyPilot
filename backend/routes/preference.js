const express = require('express');
const router = express.Router();
const { requireApiAuth } = require('../middleware/auth');
const UserPreference = require('../models/UserPreference');
const Transaction = require('../models/Transaction');
const { deleteReceiptByUrl } = require('../utils/cloudinary');
const { runWithOptionalTransaction } = require('../utils/transactionHelpers');
const { DEFAULT_CURRENCY, isValidCurrency, normalizeCurrency } = require('../utils/currency');

// GET USER PREFERENCES + TRANSACTION COUNT
router.get('/', requireApiAuth, async (req, res) => {
  try {
    const userId = req.userId;

    const [pref, transactionCount] = await Promise.all([
      UserPreference.findOne({ userId }).lean(),
      Transaction.countDocuments({ userId })
    ]);

    return res.status(200).json({
      success: true,
      data: {
        currency: pref?.currency || DEFAULT_CURRENCY,
        hasSetCurrency: Boolean(pref?.hasSetCurrency),
        transactionCount
      }
    });
  } catch (err) {
    console.error('Error fetching preferences:', err);
    return res.status(500).json({ success: false, error: 'Server Error' });
  }
});

// SET CURRENCY (Allowed on first-time setup OR whenever account has 0 transactions)
router.put('/currency', requireApiAuth, async (req, res) => {
  try {
    const userId = req.userId;
    const requestedCurrency = normalizeCurrency(req.body.currency);

    if (!isValidCurrency(requestedCurrency)) {
      return res.status(400).json({ success: false, error: 'Unsupported currency selected.' });
    }

    const [existingPref, transactionCount] = await Promise.all([
      UserPreference.findOne({ userId }),
      Transaction.countDocuments({ userId })
    ]);

    // If currency is already locked and user already has logs, require the explicit reset flow
    if (
      existingPref &&
      existingPref.hasSetCurrency &&
      transactionCount > 0 &&
      existingPref.currency !== requestedCurrency
    ) {
      return res.status(409).json({
        success: false,
        error: 'Your account already has logged transactions. Download a backup and reset your logs to change currency.'
      });
    }

    const updated = await UserPreference.findOneAndUpdate(
      { userId },
      { $set: { currency: requestedCurrency, hasSetCurrency: true } },
      { upsert: true, returnDocument: 'after', runValidators: true }
    );

    return res.status(200).json({
      success: true,
      data: {
        currency: updated.currency,
        hasSetCurrency: updated.hasSetCurrency,
        transactionCount
      }
    });
  } catch (err) {
    console.error('Error updating currency:', err);
    return res.status(500).json({ success: false, error: 'Server Error' });
  }
});

// RESET ALL LOGS & SWITCH CURRENCY (Keeps user wallets intact, cleans up Cloudinary receipts)
router.post('/currency/reset', requireApiAuth, async (req, res) => {
  try {
    const userId = req.userId;
    const requestedCurrency = normalizeCurrency(req.body.currency);
    const confirmText = typeof req.body.confirmText === 'string' ? req.body.confirmText.trim() : '';

    if (!isValidCurrency(requestedCurrency)) {
      return res.status(400).json({ success: false, error: 'Unsupported currency selected.' });
    }

    if (confirmText !== 'RESET') {
      return res.status(400).json({ success: false, error: 'Type RESET to confirm wiping your logs.' });
    }

    const receiptDocs = await Transaction.find({
      userId,
      imageUrl: { $ne: null }
    }).select('imageUrl');

    const receiptUrls = receiptDocs.map((doc) => doc.imageUrl).filter(Boolean);
    let deletedTransactions = 0;

    const updatedPref = await runWithOptionalTransaction(async (session) => {
      const opts = session ? { session } : undefined;
      const deleteResult = await Transaction.deleteMany({ userId }, opts);
      deletedTransactions = deleteResult.deletedCount || 0;

      const prefOpts = { upsert: true, returnDocument: 'after', runValidators: true };
      if (session) prefOpts.session = session;

      return UserPreference.findOneAndUpdate(
        { userId },
        { $set: { currency: requestedCurrency, hasSetCurrency: true } },
        prefOpts
      );
    });

    if (receiptUrls.length > 0) {
      await Promise.allSettled(receiptUrls.map((url) => deleteReceiptByUrl(url, userId)));
    }

    return res.status(200).json({
      success: true,
      data: {
        currency: updatedPref.currency,
        hasSetCurrency: updatedPref.hasSetCurrency,
        transactionCount: 0,
        deletedTransactions
      }
    });
  } catch (err) {
    console.error('Error resetting currency:', err);
    return res.status(500).json({ success: false, error: 'Server Error' });
  }
});

module.exports = router;