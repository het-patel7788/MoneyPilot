import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '@clerk/clerk-react';
import useAxios from '../api/axios';
import {
  DEFAULT_CURRENCY,
  getCurrencyConfig,
  formatMoney as formatMoneyUtil
} from '../utils/currency';

const CurrencyContext = createContext();

export const CurrencyProvider = ({ children }) => {
  const { isLoaded, isSignedIn } = useAuth();
  const axios = useAxios();

  const [currency, setCurrency] = useState(DEFAULT_CURRENCY);
  const [hasSetCurrency, setHasSetCurrency] = useState(true);
  const [transactionCount, setTransactionCount] = useState(0);
  const [preferencesLoading, setPreferencesLoading] = useState(true);
  const [isCurrencyModalOpen, setIsCurrencyModalOpen] = useState(false);

  const fetchPreferences = useCallback(async () => {
    if (!isLoaded) return;

    if (!isSignedIn) {
      setCurrency(DEFAULT_CURRENCY);
      setHasSetCurrency(true);
      setTransactionCount(0);
      setPreferencesLoading(false);
      setIsCurrencyModalOpen(false);
      return;
    }

    setPreferencesLoading(true);
    try {
      const res = await axios.get('/api/preferences');
      const data = res.data?.data;
      if (data) {
        setCurrency(data.currency || DEFAULT_CURRENCY);
        setHasSetCurrency(Boolean(data.hasSetCurrency));
        setTransactionCount(Number(data.transactionCount) || 0);
      }
    } catch (err) {
      console.error('Failed to load currency preferences:', err);
    } finally {
      setPreferencesLoading(false);
    }
  }, [isLoaded, isSignedIn, axios]);

  useEffect(() => {
    fetchPreferences();
  }, [fetchPreferences]);

  const setAccountCurrency = async (nextCurrency) => {
    const res = await axios.put('/api/preferences/currency', { currency: nextCurrency });
    const data = res.data?.data;
    if (data) {
      setCurrency(data.currency);
      setHasSetCurrency(Boolean(data.hasSetCurrency));
      setTransactionCount(Number(data.transactionCount) || 0);
    }
    return data;
  };

  const resetAndSwitchCurrency = async (nextCurrency, confirmText) => {
    const res = await axios.post('/api/preferences/currency/reset', {
      currency: nextCurrency,
      confirmText
    });
    const data = res.data?.data;
    if (data) {
      setCurrency(data.currency);
      setHasSetCurrency(Boolean(data.hasSetCurrency));
      setTransactionCount(0);
    }
    return data;
  };

  const openCurrencyModal = useCallback(async () => {
    await fetchPreferences();
    setIsCurrencyModalOpen(true);
  }, [fetchPreferences]);

  const closeCurrencyModal = useCallback(() => {
    setIsCurrencyModalOpen(false);
  }, []);

  const currencyConfig = useMemo(() => getCurrencyConfig(currency), [currency]);

  const formatMoney = useCallback(
    (amount, options) => formatMoneyUtil(amount, currency, options),
    [currency]
  );

  const showOnboardingModal = isLoaded && isSignedIn && !preferencesLoading && !hasSetCurrency;

  return (
    <CurrencyContext.Provider
      value={{
        currency,
        currencyConfig,
        hasSetCurrency,
        transactionCount,
        preferencesLoading,
        isCurrencyModalOpen,
        showOnboardingModal,
        formatMoney,
        setAccountCurrency,
        resetAndSwitchCurrency,
        openCurrencyModal,
        closeCurrencyModal,
        refreshPreferences: fetchPreferences
      }}
    >
      {children}
    </CurrencyContext.Provider>
  );
};

export const useCurrency = () => useContext(CurrencyContext);