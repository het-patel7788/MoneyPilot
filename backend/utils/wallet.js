const normalizeWallet = (wallet) => {
  if (typeof wallet !== 'string') return 'personal';
  const cleaned = wallet.trim().toLowerCase();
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

module.exports = { normalizeWallet, getWalletFilter };