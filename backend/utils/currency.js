const SUPPORTED_CURRENCIES = {
  INR: { code: 'INR', symbol: '₹', name: 'Indian Rupee', locale: 'en-IN' },
  USD: { code: 'USD', symbol: '$', name: 'US Dollar', locale: 'en-US' },
  EUR: { code: 'EUR', symbol: '€', name: 'Euro', locale: 'en-US' },
  JPY: { code: 'JPY', symbol: '¥', name: 'Japanese Yen', locale: 'en-US' },
  RUB: { code: 'RUB', symbol: '₽', name: 'Russian Ruble', locale: 'en-US' },
  AED: { code: 'AED', symbol: 'AED ', name: 'UAE Dirham', locale: 'en-US' }
};

const CURRENCY_CODES = Object.keys(SUPPORTED_CURRENCIES);
const DEFAULT_CURRENCY = 'INR';

const normalizeCurrency = (code) => {
  if (typeof code !== 'string') return '';
  return code.trim().toUpperCase();
};

const isValidCurrency = (code) => {
  const normalized = normalizeCurrency(code);
  return Object.prototype.hasOwnProperty.call(SUPPORTED_CURRENCIES, normalized);
};

const getCurrencyConfig = (code) => {
  const normalized = normalizeCurrency(code);
  return SUPPORTED_CURRENCIES[normalized] || SUPPORTED_CURRENCIES[DEFAULT_CURRENCY];
};

const formatCurrencyAmount = (amount, code = DEFAULT_CURRENCY, { round = false } = {}) => {
  const cfg = getCurrencyConfig(code);
  const numeric = Number(amount) || 0;
  const value = round ? Math.round(Math.abs(numeric)) : Math.abs(numeric);
  const formatted = value.toLocaleString(cfg.locale, {
    maximumFractionDigits: round ? 0 : 2
  });
  return `${numeric < 0 ? '-' : ''}${cfg.symbol}${formatted}`;
};

module.exports = {
  SUPPORTED_CURRENCIES,
  CURRENCY_CODES,
  DEFAULT_CURRENCY,
  normalizeCurrency,
  isValidCurrency,
  getCurrencyConfig,
  formatCurrencyAmount
};