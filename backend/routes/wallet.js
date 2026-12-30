const express = require('express');
const router = express.Router();
const { requireApiAuth } = require('../middleware/auth');
const Wallet = require('../models/Wallet');
const Transaction = require('../models/Transaction');
const { deleteReceiptByUrl } = require('../utils/cloudinary');
const { RESERVED_WALLET_SLUGS, toWalletSlug } = require('../utils/wallet');

const MAX_WALLETS = 8;

const DEFAULT_WALLETS = [
  {
    slug: 'home',
    label: 'Home',
    iconName: 'Home',
    color: 'text-emerald-400',
    bg: 'bg-emerald-500/10',
    isDefault: true,
    order: 0
  },
  {
    slug: 'personal',
    label: 'Personal',
    iconName: 'User',
    color: 'text-teal-400',
    bg: 'bg-teal-500/10',
    isDefault: true,
    order: 1
  },
  {
    slug: 'business',
    label: 'Business',
    iconName: 'Briefcase',
    color: 'text-blue-400',
    bg: 'bg-blue-500/10',
    isDefault: true,
    order: 2
  },
  {
    slug: 'travel',
    label: 'Travel',
    iconName: 'Plane',
    color: 'text-purple-400',
    bg: 'bg-purple-500/10',
    isDefault: true,
    order: 3
  }
];

const sanitizeLabel = (str) => {
  if (typeof str !== 'string') return '';
  return str.trim().replace(/[<>"]/g, '').substring(0, 40);
};

const formatWallet = (w) => ({
  _id: w._id,
  id: w.slug,
  slug: w.slug,
  path: w.slug === 'home' ? '/' : `/${w.slug}`,
  label: w.label,
  iconName: w.iconName,
  color: w.color,
  bg: w.bg,
  isDefault: w.isDefault
});

const ensureUserWallets = async (userId) => {
  const ops = DEFAULT_WALLETS.map((w) => {
    const { order, label, ...rest } = w;
    return {
      updateOne: {
        filter: { userId, slug: w.slug },
        update: {
          $setOnInsert: { ...rest, userId },
          $set: { order, label }
        },
        upsert: true
      }
    };
  });

  // Register any legacy custom wallets from existing transactions without exceeding MAX_WALLETS
  const [existingWallets, existingTxWallets] = await Promise.all([
    Wallet.find({ userId }).select('slug').lean(),
    Transaction.distinct('wallet', { userId })
  ]);

  const knownSlugs = new Set(existingWallets.map((w) => w.slug));
  DEFAULT_WALLETS.forEach((w) => knownSlugs.add(w.slug));
  let remainingSlots = Math.max(0, MAX_WALLETS - knownSlugs.size);

  existingTxWallets.forEach((rawWallet) => {
    if (remainingSlots <= 0) return;
    const slug = toWalletSlug(rawWallet);
    if (!slug || RESERVED_WALLET_SLUGS.has(slug) || knownSlugs.has(slug)) return;

    knownSlugs.add(slug);
    remainingSlots -= 1;

    ops.push({
      updateOne: {
        filter: { userId, slug },
        update: {
          $setOnInsert: {
            userId,
            slug,
            label: slug
              .split('-')
              .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
              .join(' '),
            iconName: 'Wallet',
            color: 'text-yellow-400',
            bg: 'bg-yellow-500/10',
            isDefault: false,
            order: 10
          }
        },
        upsert: true
      }
    });
  });

  if (ops.length > 0) {
    await Wallet.bulkWrite(ops, { ordered: false });
  }
};

// @route   GET /api/wallets
// @desc    Get all wallets for logged-in user (auto-seeds defaults)
router.get('/', requireApiAuth, async (req, res) => {
  try {
    const userId = req.userId;
    await ensureUserWallets(userId);

    const wallets = await Wallet.find({ userId }).sort({ order: 1, createdAt: 1 });
    return res.status(200).json({
      success: true,
      data: wallets.map(formatWallet)
    });
  } catch (err) {
    console.error('Error fetching wallets:', err);
    return res.status(500).json({ success: false, error: 'Server Error' });
  }
});

// @route   POST /api/wallets
// @desc    Create a new custom wallet
router.post('/', requireApiAuth, async (req, res) => {
  try {
    const userId = req.userId;
    await ensureUserWallets(userId);

    const label = sanitizeLabel(req.body.name || req.body.label);
    if (!label) {
      return res.status(400).json({ success: false, error: 'Please provide a wallet name.' });
    }

    const slug = toWalletSlug(label);
    if (!slug) {
      return res.status(400).json({ success: false, error: 'Wallet name must contain letters or numbers.' });
    }

    if (RESERVED_WALLET_SLUGS.has(slug)) {
      return res.status(400).json({ success: false, error: 'This wallet name is reserved. Please choose another.' });
    }

    const count = await Wallet.countDocuments({ userId });
    if (count >= MAX_WALLETS) {
      return res.status(400).json({ success: false, error: `Limit reached (Max ${MAX_WALLETS - 1} wallets).` });
    }

    const exists = await Wallet.findOne({ userId, slug });
    if (exists) {
      return res.status(409).json({ success: false, error: 'A wallet with this name already exists.' });
    }

    const formattedLabel = label.charAt(0).toUpperCase() + label.slice(1);
    const created = await Wallet.create({
      userId,
      slug,
      label: formattedLabel,
      iconName: 'Wallet',
      color: 'text-yellow-400',
      bg: 'bg-yellow-500/10',
      isDefault: false,
      order: 10
    });

    return res.status(201).json({
      success: true,
      data: formatWallet(created)
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ success: false, error: 'A wallet with this name already exists.' });
    }
    console.error('Error creating wallet:', err);
    return res.status(500).json({ success: false, error: 'Server Error' });
  }
});

// @route   PUT /api/wallets/:slug
// @desc    Rename a custom wallet (keeps slug intact so transactions stay linked)
router.put('/:slug', requireApiAuth, async (req, res) => {
  try {
    const userId = req.userId;
    const slug = toWalletSlug(req.params.slug);
    const label = sanitizeLabel(req.body.name || req.body.label);

    if (!label) {
      return res.status(400).json({ success: false, error: 'Please provide a valid wallet name.' });
    }

    const wallet = await Wallet.findOne({ userId, slug });
    if (!wallet) {
      return res.status(404).json({ success: false, error: 'Wallet not found.' });
    }

    if (wallet.isDefault) {
      return res.status(400).json({ success: false, error: 'Default wallets cannot be renamed.' });
    }

    wallet.label = label;
    await wallet.save();

    return res.status(200).json({
      success: true,
      data: formatWallet(wallet)
    });
  } catch (err) {
    console.error('Error updating wallet:', err);
    return res.status(500).json({ success: false, error: 'Server Error' });
  }
});

// @route   DELETE /api/wallets/:slug
// @desc    Delete a custom wallet, its transactions, and any Cloudinary receipts
router.delete('/:slug', requireApiAuth, async (req, res) => {
  try {
    const userId = req.userId;
    const slug = toWalletSlug(req.params.slug);

    const wallet = await Wallet.findOne({ userId, slug });
    if (!wallet) {
      return res.status(404).json({ success: false, error: 'Wallet not found.' });
    }

    if (wallet.isDefault) {
      return res.status(400).json({ success: false, error: 'Default wallets cannot be deleted.' });
    }

    const receiptDocs = await Transaction.find({
      userId,
      wallet: slug,
      imageUrl: { $ne: null }
    }).select('imageUrl');

    const deletedTx = await Transaction.deleteMany({ userId, wallet: slug });
    await wallet.deleteOne();

    if (receiptDocs.length > 0) {
      await Promise.allSettled(receiptDocs.map((doc) => deleteReceiptByUrl(doc.imageUrl, userId)));
    }

    return res.status(200).json({
      success: true,
      deletedTransactions: deletedTx.deletedCount
    });
  } catch (err) {
    console.error('Error deleting wallet:', err);
    return res.status(500).json({ success: false, error: 'Server Error' });
  }
});

module.exports = router;