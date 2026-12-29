const express = require('express');
const router = express.Router();
const { requireApiAuth } = require('../middleware/auth');
const Transaction = require('../models/Transaction');
const { getWalletFilter } = require('../utils/wallet');

const roundMoney = (val) => Math.round((Number(val) || 0) * 100) / 100;

// @route   GET /api/stats (SECURED)
router.get('/', requireApiAuth, async (req, res) => {
  try {
    const userId = req.userId;
    const requestedWallet =
      typeof req.query.wallet === 'string' ? req.query.wallet.trim().toLowerCase() : '';
    const isAllWallets = requestedWallet === 'all' || requestedWallet === 'overview';

    const query = isAllWallets
      ? { userId }
      : { wallet: getWalletFilter(req.query.wallet), userId };

    const transactions = await Transaction.find(query).sort({ date: -1, createdAt: -1 });

    // 1. CASH BALANCE (Liquid)
    const rawCashBalance = transactions.reduce((acc, item) => {
      if (item.status === 'closed') return acc;
      if (item.type === 'income') return acc + Math.abs(item.amount);
      if (item.type === 'expense') return acc - Math.abs(item.amount);
      return acc; // Investments don't count as cash
    }, 0);

    // 2. ASSET VALUE (Locked)
    const rawAssetValue = transactions.reduce((acc, item) => {
      if (item.status === 'closed') return acc;
      if (item.type === 'investment') {
        const hasUpdatedValue = typeof item.currentValue === 'number' && item.currentValue > 0;
        const val = hasUpdatedValue ? item.currentValue : item.amount;
        return acc + Math.abs(val);
      }
      return acc;
    }, 0);

    const cashBalance = roundMoney(rawCashBalance);
    const assetValue = roundMoney(rawAssetValue);
    const netWorth = roundMoney(cashBalance + assetValue);

    return res.status(200).json({
      success: true,
      cashBalance,
      assetValue,
      netWorth,
      transactions
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, error: 'Server Error' });
  }
});

module.exports = router;