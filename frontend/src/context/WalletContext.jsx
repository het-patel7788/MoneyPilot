import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '@clerk/clerk-react';
import useAxios from '../api/axios';

const DEFAULT_WALLETS = [
  { id: 'home', slug: 'home', path: '/', iconName: 'Home', color: 'text-emerald-400', bg: 'bg-emerald-500/10', label: 'Home', isDefault: true },
  { id: 'personal', slug: 'personal', path: '/personal', iconName: 'User', color: 'text-teal-400', bg: 'bg-teal-500/10', label: 'Personal', isDefault: true },
  { id: 'business', slug: 'business', path: '/business', iconName: 'Briefcase', color: 'text-blue-400', bg: 'bg-blue-500/10', label: 'Business', isDefault: true },
  { id: 'travel', slug: 'travel', path: '/travel', iconName: 'Plane', color: 'text-purple-400', bg: 'bg-purple-500/10', label: 'Travel', isDefault: true }
];

const WalletContext = createContext(null);

export const WalletProvider = ({ children }) => {
  const { isLoaded, isSignedIn } = useAuth();
  const axios = useAxios();

  const [wallets, setWallets] = useState(DEFAULT_WALLETS);
  const [walletsLoading, setWalletsLoading] = useState(true);

  const fetchWallets = useCallback(async () => {
    if (!isLoaded) return;

    if (!isSignedIn) {
      setWallets(DEFAULT_WALLETS);
      setWalletsLoading(false);
      return;
    }

    setWalletsLoading(true);
    try {
      const res = await axios.get('/api/wallets');
      if (res.data?.success && Array.isArray(res.data.data)) {
        setWallets(res.data.data);
      }
    } catch (err) {
      console.error('Error fetching wallets:', err);
    } finally {
      setWalletsLoading(false);
    }
  }, [isLoaded, isSignedIn, axios]);

  useEffect(() => {
    fetchWallets();
  }, [fetchWallets]);

  const addWallet = useCallback(async (name) => {
    const res = await axios.post('/api/wallets', { name });
    const created = res.data.data;
    setWallets((prev) => [...prev, created]);
    return created;
  }, [axios]);

  const editWallet = useCallback(async (slug, newName) => {
    const res = await axios.put(`/api/wallets/${slug}`, { name: newName });
    const updated = res.data.data;
    setWallets((prev) => prev.map((w) => (w.id === slug ? updated : w)));
    return updated;
  }, [axios]);

  const deleteWallet = useCallback(async (slug) => {
    await axios.delete(`/api/wallets/${slug}`);
    setWallets((prev) => prev.filter((w) => w.id !== slug));
  }, [axios]);

  const value = useMemo(() => ({
    wallets,
    walletsLoading,
    refreshWallets: fetchWallets,
    addWallet,
    editWallet,
    deleteWallet
  }), [wallets, walletsLoading, fetchWallets, addWallet, editWallet, deleteWallet]);

  return (
    <WalletContext.Provider value={value}>
      {children}
    </WalletContext.Provider>
  );
};

export const useWallets = () => {
  const context = useContext(WalletContext);
  if (!context) {
    throw new Error('useWallets must be used within a WalletProvider');
  }
  return context;
};