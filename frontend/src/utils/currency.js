export const CURRENCIES = [
  { code: 'INR', symbol: '₹', shortSymbol: '₹', name: 'Indian Rupee', locale: 'en-IN', flag: '🇮🇳' },
  { code: 'USD', symbol: '$', shortSymbol: '$', name: 'US Dollar', locale: 'en-US', flag: '🇺🇸' },
  { code: 'EUR', symbol: '€', shortSymbol: '€', name: 'Euro', locale: 'en-US', flag: '🇪🇺' },
  { code: 'JPY', symbol: '¥', shortSymbol: '¥', name: 'Japanese Yen', locale: 'en-US', flag: '🇯🇵' },
  { code: 'RUB', symbol: '₽', shortSymbol: '₽', name: 'Russian Ruble', locale: 'en-US', flag: '🇷🇺' },
  { code: 'AED', symbol: 'AED ', shortSymbol: 'AED', name: 'UAE Dirham', locale: 'en-US', flag: '🇦🇪' }
];

export const CURRENCY_MAP = CURRENCIES.reduce((acc, item) => {
  acc[item.code] = item;
  return acc;
}, {});

export const DEFAULT_CURRENCY = 'INR';

export const getCurrencyConfig = (code) => {
  const normalized = typeof code === 'string' ? code.trim().toUpperCase() : '';
  return CURRENCY_MAP[normalized] || CURRENCY_MAP[DEFAULT_CURRENCY];
};

export const formatMoney = (amount, code = DEFAULT_CURRENCY, options = {}) => {
  const { showPlus = false, spaced = false, round = false } = options;
  const cfg = getCurrencyConfig(code);
  const numeric = Number(amount) || 0;
  const absVal = round ? Math.round(Math.abs(numeric)) : Math.abs(numeric);
  const formattedNumber = absVal.toLocaleString(cfg.locale, {
    maximumFractionDigits: round ? 0 : 2
  });

  const sign = numeric < 0 ? '-' : (showPlus && numeric > 0 ? '+' : '');
  const sym = spaced && !cfg.symbol.endsWith(' ') ? `${cfg.symbol} ` : cfg.symbol;
  return `${sign}${sym}${formattedNumber}`;
};

// Dynamically format exit text from structured exitMeta if available (falls back to saved text)
export const formatExitText = (tx, code = DEFAULT_CURRENCY) => {
  if (!tx?.exitMeta) return tx?.text || '';

  const {
    label = 'Strategy Exit',
    assetName = '',
    principal = 0,
    totalValue = 0,
    withdrawAmount = 0,
    remainingAmount = 0,
    isWriteOff = false
  } = tx.exitMeta;

  const principalStr = formatMoney(principal, code, { round: true });
  const totalStr = formatMoney(totalValue, code, { round: true });
  const withdrawStr = formatMoney(withdrawAmount, code, { round: true });
  const remainingStr = formatMoney(remainingAmount, code, { round: true });

  const valStory = `(${principalStr} ➔ ${totalStr})`;

  let splitStory = '';
  if (isWriteOff || (totalValue === 0 && withdrawAmount === 0 && remainingAmount === 0)) {
    splitStory = ' • Written Off (100% Loss)';
  } else if (remainingAmount > 0) {
    splitStory = ` • Cash: ${withdrawStr} | Active: ${remainingStr}`;
  } else {
    splitStory = ` • Cash Out: ${withdrawStr}`;
  }

  return `${label}: ${assetName} ${valStory}${splitStory}`;
};