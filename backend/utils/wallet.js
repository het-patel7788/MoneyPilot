const DEFAULT_WALLET_SLUGS = new Set(['personal', 'business', 'travel']);

const RESERVED_WALLET_SLUGS = new Set([
  'home',
  'overview',
  'all',
  'personal',
  'business',
  'travel',
  'investment',
  'sign-in',
  'sign-up',
  'api'
]);

const FORBIDDEN_TX_WALLETS = new Set([
  'investment',
  'sign-in',
  'sign-up',
  'api'
]);

const toWalletSlug = (str) => {
  if (typeof str !== 'string') return '';
  return str
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .substring(0, 40);
};

const normalizeWallet = (wallet) => {
  if (typeof wallet !== 'string') return 'personal';
  const cleaned = toWalletSlug(wallet);
  if (!cleaned || cleaned === 'home' || cleaned === 'all' || cleaned === 'overview') {
    return 'personal';
  }
  return cleaned;
};

const getWalletFilter = (wallet) => {
  const normalized = normalizeWallet(wallet);
  if (normalized === 'personal') {
    return { $in: ['personal', 'home'] };
  }
  return normalized;
};

module.exports = {
  DEFAULT_WALLET_SLUGS,
  RESERVED_WALLET_SLUGS,
  FORBIDDEN_TX_WALLETS,
  toWalletSlug,
  normalizeWallet,
  getWalletFilter
};