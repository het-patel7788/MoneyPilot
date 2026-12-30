import React, { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from 'react';
import { useLocation, Link, useNavigate, useOutletContext } from 'react-router-dom';
import { useAuth } from "@clerk/clerk-react";
import useAxios from '../api/axios';
import {
  Plus,
  PieChart,
  ArrowRight,
  ArrowLeft,
  Home,
  LayoutDashboard,
  History,
  StickyNote,
  Loader,
  Search,
  Filter,
  ChevronDown,
  TrendingUp,
  TrendingDown,
  X,
  Download,
  User,
  Briefcase,
  Plane,
  Wallet,
  Sparkles
} from 'lucide-react';
import TransactionList from '../components/transactions/TransactionList';
import WalletAnalyticsCard from '../components/analytics/WalletAnalyticsCard';
import { buildCombinedLedger, formatMonthLabel, roundMoney } from '../utils/ledgerHelpers';
import { useCurrency } from '../context/CurrencyContext';
import { useWallets } from '../context/WalletContext';
import { generateLedgerTxt, downloadTxtFile } from '../utils/exportTxt';

const AddTransactionModal = lazy(() => import('../components/transactions/AddTransactionModal'));
const InvestmentView = lazy(() => import('../components/investments/InvestmentView'));

const WALLET_ICON_MAP = { User, Briefcase, Plane, Wallet };

const MOBILE_WALLET_TABS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'history', label: 'History', icon: History },
  { id: 'investments', label: 'Investments', icon: PieChart },
  { id: 'notes', label: 'Notes', icon: StickyNote }
];

const Dashboard = ({ walletType, walletLabel }) => {
  const { isLoaded, isSignedIn } = useAuth();
  const navigate = useNavigate();
  const axios = useAxios();
  const { currency, formatMoney, refreshPreferences } = useCurrency();
  const { wallets } = useWallets();
  const { onOpenGuide } = useOutletContext() || {};

  const [netWorth, setNetWorth] = useState(0);
  const [cashBalance, setCashBalance] = useState(0);
  const [assetValue, setAssetValue] = useState(0);
  const [transactions, setTransactions] = useState([]);
  const [actionError, setActionError] = useState('');
  const [guestBannerDismissed, setGuestBannerDismissed] = useState(false);

  // --- SEARCH & FILTER STATES ---
  const [searchTerm, setSearchTerm] = useState('');
  const [activeFilter, setActiveFilter] = useState('All');

  // --- MOBILE TAB STATE ---
  const [mobileListTab, setMobileListTab] = useState('income'); // 'income' or 'expense'

  // --- PAGINATION STATE ---
  const [visibleCount, setVisibleCount] = useState(35);

  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editTransaction, setEditTransaction] = useState(null);

  const fetchControllerRef = useRef(null);

  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const rawView = searchParams.get('view') || 'dashboard';

  const normalizedRouteWallet = (walletType || 'home').toLowerCase();
  const isHome = normalizedRouteWallet === 'home';
  const activeView = isHome ? 'dashboard' : rawView;
  const apiWallet = isHome ? 'all' : normalizedRouteWallet;
  const displayWalletName = isHome
    ? 'Home'
    : walletLabel || (normalizedRouteWallet.charAt(0).toUpperCase() + normalizedRouteWallet.slice(1));

  const themes = {
    home: { text: "Total Net Worth", color: "text-emerald-400" },
    personal: { text: "Personal Net Worth", color: "text-teal-400" },
    business: { text: "Business Wallet", color: "text-blue-400" },
    travel: { text: "Travel Budget", color: "text-purple-400" }
  };
  const currentTheme = themes[normalizedRouteWallet] || {
    text: `${displayWalletName} Net Worth`,
    color: "text-yellow-400"
  };

  // Reset ledger UI controls when switching wallets
  useEffect(() => {
    setSearchTerm('');
    setActiveFilter('All');
    setVisibleCount(35);
    setActionError('');
  }, [normalizedRouteWallet]);

  // --- PENDING GUEST DRAFT RESTORE ---
  useEffect(() => {
    if (isLoaded && isSignedIn) {
      const saved = localStorage.getItem('pendingTransaction');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          const rawWallet = (parsed.wallet || 'personal').toLowerCase();
          const savedWallet =
            rawWallet === 'home' || rawWallet === 'all' || rawWallet === 'overview'
              ? 'personal'
              : rawWallet;

          if (savedWallet !== normalizedRouteWallet) {
            navigate(`/${savedWallet}`);
            return;
          }
          setEditTransaction(parsed);
          setIsModalOpen(true);
          localStorage.removeItem('pendingTransaction');
        } catch {
          localStorage.removeItem('pendingTransaction');
        }
      }
    }
  }, [isLoaded, isSignedIn, normalizedRouteWallet, navigate]);

  const fetchStats = useCallback(async () => {
    if (!isLoaded) return;

    if (fetchControllerRef.current) {
      fetchControllerRef.current.abort();
    }

    if (!isSignedIn) {
      fetchControllerRef.current = null;
      setNetWorth(0);
      setCashBalance(0);
      setAssetValue(0);
      setTransactions([]);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    fetchControllerRef.current = controller;
    setLoading(true);

    try {
      const response = await axios.get('/api/stats', {
        params: { wallet: apiWallet },
        signal: controller.signal
      });

      if (controller.signal.aborted) return;

      setNetWorth(response.data.netWorth);
      setCashBalance(response.data.cashBalance);
      setAssetValue(response.data.assetValue);

      const sortedTransactions = [...(response.data.transactions || [])].sort((a, b) => {
        const dateA = new Date(a.date).getTime();
        const dateB = new Date(b.date).getTime();
        if (dateA !== dateB) return dateB - dateA;
        if (a._id < b._id) return 1;
        if (a._id > b._id) return -1;
        return 0;
      });

      setTransactions(sortedTransactions);
      setActionError('');
    } catch (error) {
      if (error?.name === 'CanceledError' || error?.code === 'ERR_CANCELED' || controller.signal.aborted) {
        return;
      }
      console.error("Error fetching stats:", error);
      setActionError('Could not load dashboard data. Please refresh and try again.');
    } finally {
      if (fetchControllerRef.current === controller) {
        setLoading(false);
      }
    }
  }, [apiWallet, isLoaded, isSignedIn, axios]);

  useEffect(() => {
    fetchStats();
    return () => {
      if (fetchControllerRef.current) {
        fetchControllerRef.current.abort();
      }
    };
  }, [fetchStats]);

  const handleTransactionSuccess = () => {
    setIsModalOpen(false);
    setActionError('');
    fetchStats();
    refreshPreferences();
  };

  const handleEdit = (transaction) => {
    if (!isSignedIn) { navigate('/sign-in'); return; }
    setActionError('');
    setEditTransaction(transaction);
    setIsModalOpen(true);
  };

  const handleDeleteTransaction = async (id) => {
    if (!isSignedIn) { navigate('/sign-in'); return; }
    setActionError('');
    try {
      await axios.delete(`/api/transaction/${id}`);
      await fetchStats();
      refreshPreferences();
    } catch (error) {
      console.error("Error deleting transaction:", error);
      setActionError(error?.response?.data?.error || 'Could not delete transaction.');
      throw error;
    }
  };

  const handleExportWalletTxt = () => {
    const scopeLabel = isHome ? 'All Wallets' : `${displayWalletName} Wallet`;
    const content = generateLedgerTxt({
      transactions,
      wallets,
      currencyCode: currency,
      scopeLabel
    });
    const d = new Date();
    const dateTag = `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
    const safeName = (isHome ? 'All_Wallets' : displayWalletName).replace(/[^a-z0-9_-]/gi, '_');
    downloadTxtFile(content, `MoneyPilot_${safeName}_${dateTag}.txt`);
  };

  // --- PER-WALLET BREAKDOWN FOR HOME PAGE ---
  const walletBreakdowns = useMemo(() => {
    if (!isHome) return [];

    const realWallets = wallets.filter((w) => w.id !== 'home');
    const grouped = new Map();

    transactions.forEach((tx) => {
      const raw = (tx.wallet || 'personal').toLowerCase();
      const key = raw === 'home' ? 'personal' : raw;
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(tx);
    });

    return realWallets.map((w) => {
      const wTxs = grouped.get(w.id) || [];
      let wCash = 0;
      let wAsset = 0;

      wTxs.forEach((item) => {
        if (item.status === 'closed') return;
        if (item.type === 'income') {
          wCash += Math.abs(item.amount);
        } else if (item.type === 'expense') {
          wCash -= Math.abs(item.amount);
        } else if (item.type === 'investment') {
          const hasUpdatedVal = typeof item.currentValue === 'number' && item.currentValue > 0;
          wAsset += Math.abs(hasUpdatedVal ? item.currentValue : item.amount);
        }
      });

      const cash = roundMoney(wCash);
      const asset = roundMoney(wAsset);
      return {
        ...w,
        cashBalance: cash,
        assetValue: asset,
        netWorth: roundMoney(cash + asset),
        txCount: wTxs.length
      };
    });
  }, [isHome, wallets, transactions]);

  // --- COLLAPSED INVESTMENT FAMILIES + REGULAR LEDGER ROWS (Wallet pages only) ---
  const { combinedLedger, uniqueMonths } = useMemo(
    () => (isHome ? { combinedLedger: [], uniqueMonths: [] } : buildCombinedLedger(transactions)),
    [isHome, transactions]
  );

  // --- LATEST 4 ITEMS FOR WALLET DASHBOARD RECENT ACTIVITY ---
  const recentActivity = useMemo(() => {
    if (isHome) return [];
    return combinedLedger
      .filter((tx) => tx.isInvestmentSummary || tx.type !== 'investment')
      .sort((a, b) => {
        const dateA = new Date(a.date || a.createdAt).getTime();
        const dateB = new Date(b.date || b.createdAt).getTime();
        if (dateA !== dateB) return dateB - dateA;
        const timeA = new Date(a.createdAt || a.date).getTime();
        const timeB = new Date(b.createdAt || b.date).getTime();
        return timeB - timeA;
      })
      .slice(0, 4);
  }, [isHome, combinedLedger]);

  const filterTransactions = (txs) => {
    const query = searchTerm.trim().toLowerCase();
    return txs.filter((t) => {
      const matchesSearch = !query
        ? true
        : t.isInvestmentSummary
          ? t.searchText.includes(query)
          : (t.text || '').toLowerCase().includes(query);

      let matchesFilter = true;
      if (activeFilter === 'All') {
        matchesFilter = true;
      } else if (activeFilter === 'income' || activeFilter === 'expense') {
        matchesFilter = !t.isInvestmentSummary && t.type === activeFilter;
      } else if (activeFilter === 'investment') {
        matchesFilter = Boolean(t.isInvestmentSummary);
      } else {
        matchesFilter = t.isInvestmentSummary
          ? t.months.includes(activeFilter)
          : formatMonthLabel(t.date) === activeFilter;
      }

      return matchesSearch && matchesFilter;
    });
  };

  const allMoneyIn = filterTransactions(
    combinedLedger.filter((t) => (t.isInvestmentSummary ? t.ledgerColumn === 'in' : t.amount >= 0))
  );

  const allExpenses = filterTransactions(
    combinedLedger.filter((t) => (t.isInvestmentSummary ? t.ledgerColumn === 'out' : t.amount < 0))
  );

  const isSearching = searchTerm !== '' || activeFilter !== 'All';

  const moneyIn = isSearching ? allMoneyIn : allMoneyIn.slice(0, visibleCount);
  const expenses = isSearching ? allExpenses : allExpenses.slice(0, visibleCount);

  const hasMore = !isSearching && (visibleCount < allMoneyIn.length || visibleCount < allExpenses.length);

  const loadMore = () => {
    setVisibleCount((prev) => prev + 35);
  };

  if (!isLoaded || loading) {
    return (
      <div className="flex h-[calc(100vh-100px)] items-center justify-center w-full">
        <div className="flex flex-col items-center gap-4">
          <Loader className="animate-spin text-emerald-400" size={40} />
          <p className="text-slate-400 animate-pulse text-sm">Loading Data...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="animate-fade-in w-full min-w-0 overflow-x-hidden pl-0 md:pl-6 mt-2">

      {/* MOBILE QUICK BACK BAR (Individual wallets only) */}
      {!isHome && (
        <div className="flex md:hidden items-center justify-between gap-2 mb-3">
          {activeView === 'dashboard' ? (
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800/80 border border-white/10 text-xs font-semibold text-slate-300 active:scale-95 transition-all"
            >
              <ArrowLeft size={14} /> Home
            </Link>
          ) : (
            <>
              <Link
                to="?view=dashboard"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800/80 border border-white/10 text-xs font-semibold text-slate-300 active:scale-95 transition-all"
              >
                <ArrowLeft size={14} /> {displayWalletName}
              </Link>
              <Link
                to="/"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900/80 border border-white/10 text-xs font-semibold text-emerald-400 active:scale-95 transition-all"
              >
                <Home size={13} /> Home
              </Link>
            </>
          )}
        </div>
      )}

      {/* HEADER */}
      <div className={`flex flex-col sm:flex-row sm:items-end justify-between gap-4 ${!isHome ? 'mb-4 md:mb-6' : 'mb-5 md:mb-6'}`}>
        <div>
          <h1 className="text-3xl md:text-4xl font-bold mb-1.5 text-white">
            {displayWalletName} <span className={currentTheme.color}>Dashboard</span>
          </h1>
          <p className={`text-slate-400 text-sm md:text-base ${!isHome && activeView !== 'dashboard' ? 'hidden md:block' : ''}`}>
            {isHome
              ? 'Combined net worth across all wallets — pick any wallet below to manage transactions.'
              : `Welcome to your ${displayWalletName.toLowerCase()} command center.`}
          </p>
        </div>

        {/* HOME QUICK ACTIONS */}
        {isHome && (
          <div className="flex items-center gap-2.5 shrink-0">
            {isSignedIn && transactions.length > 0 && (
              <button
                type="button"
                onClick={handleExportWalletTxt}
                title="Download full statement across all wallets (.txt)"
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-800/80 hover:bg-slate-700/80 border border-white/10 text-xs sm:text-sm font-semibold text-slate-200 hover:text-emerald-300 transition-all"
              >
                <Download size={15} />
                <span>Export All .txt</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => { setEditTransaction(null); setIsModalOpen(true); }}
              title="Quick Add (defaults to Personal wallet)"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs sm:text-sm shadow-lg shadow-emerald-500/20 transition-all active:scale-95"
            >
              <Plus size={16} strokeWidth={2.5} />
              <span>Quick Add</span>
            </button>
          </div>
        )}
      </div>

      {/* MOBILE IN-WALLET VIEW TABS (One-tap switch without opening drawer) */}
      {!isHome && (
        <div className="flex md:hidden items-center gap-1 p-1 mb-5 rounded-xl bg-slate-900/70 border border-white/5 overflow-x-auto">
          {MOBILE_WALLET_TABS.map((tab) => {
            const IconComp = tab.icon;
            const isTabActive = activeView === tab.id;
            return (
              <Link
                key={tab.id}
                to={`?view=${tab.id}`}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
                  isTabActive
                    ? `bg-white/10 ${currentTheme.color} shadow-sm`
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <IconComp size={14} className="shrink-0" />
                <span>{tab.label}</span>
              </Link>
            );
          })}
        </div>
      )}

      {/* GUEST PREVIEW BANNER */}
      {!isSignedIn && !guestBannerDismissed && (
        <div className="mb-5 p-3.5 md:p-4 rounded-2xl bg-gradient-to-r from-emerald-500/10 via-slate-800/80 to-indigo-500/10 border border-emerald-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-emerald-500/15 text-emerald-400 shrink-0">
              <Sparkles size={16} />
            </div>
            <p className="text-xs md:text-sm text-slate-200 leading-relaxed">
              <span className="font-bold text-emerald-300">Preview Mode</span> — Sign in to save your wallets, transactions, and receipts.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
            {onOpenGuide && (
              <button
                type="button"
                onClick={onOpenGuide}
                className="px-3.5 py-1.5 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 font-semibold text-xs transition-colors"
              >
                How it works
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('/sign-in')}
              className="px-4 py-1.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition-colors"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setGuestBannerDismissed(true)}
              aria-label="Dismiss preview banner"
              className="p-1.5 text-slate-400 hover:text-white transition-colors"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {actionError && (
        <div className="mb-5 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm flex items-center justify-between gap-3">
          <span>{actionError}</span>
          <button
            onClick={() => setActionError('')}
            className="text-rose-400 hover:text-white shrink-0"
            aria-label="Dismiss error"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* VIEW 1: DASHBOARD (HOME OR INDIVIDUAL WALLET) */}
      {activeView === 'dashboard' && (
        <div className="space-y-6">
          {isHome ? (
            /* HOME: BALANCED 5/7 COMPACT GRID */
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-5 items-stretch">
              {/* NET WORTH CARD (5 COLS) */}
              <div className="lg:col-span-5 p-5 md:p-6 rounded-2xl bg-[#1e293b] border border-white/5 shadow-xl flex flex-col justify-between gap-6">
                <div>
                  <h2 className="text-slate-400 text-xs font-semibold uppercase tracking-wider">
                    {currentTheme.text}
                  </h2>
                  <p className={`text-4xl md:text-5xl font-bold mt-2.5 ${currentTheme.color} drop-shadow-[0_0_15px_rgba(255,255,255,0.1)]`}>
                    {formatMoney(netWorth, { spaced: true })}
                  </p>
                </div>

                <div className="pt-4 border-t border-white/10 grid grid-cols-2 gap-6">
                  <div>
                    <p className="text-[10px] md:text-xs text-slate-400 uppercase tracking-wider">Cash Available</p>
                    <p className="text-lg md:text-xl font-bold text-emerald-400 mt-1.5">
                      {formatMoney(cashBalance, { spaced: true })}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] md:text-xs text-slate-400 uppercase tracking-wider">Invested Assets</p>
                    <p className="text-lg md:text-xl font-bold text-purple-400 mt-1.5">
                      {formatMoney(assetValue, { spaced: true })}
                    </p>
                  </div>
                </div>
              </div>

              {/* COMPACT ANALYTICS CHART (7 COLS) */}
              <div className="lg:col-span-7 flex flex-col">
                <WalletAnalyticsCard
                  transactions={transactions}
                  walletBreakdowns={walletBreakdowns}
                  isSignedIn={isSignedIn}
                />
              </div>
            </div>
          ) : (
            /* INDIVIDUAL WALLET: NET WORTH + ADD TRANSACTION + RECENT ACTIVITY */
            <div className="space-y-6">
              <div className="flex flex-col md:flex-row gap-4 md:gap-6 items-stretch">
                <div className="flex-1 p-6 md:p-8 rounded-2xl bg-[#1e293b] border border-white/5 shadow-xl flex flex-col justify-between gap-6">
                  <div>
                    <h2 className="text-slate-400 text-xs md:text-sm font-medium uppercase tracking-wider">{currentTheme.text}</h2>
                    <p className={`text-4xl md:text-5xl font-bold mt-2 ${currentTheme.color} drop-shadow-[0_0_15px_rgba(255,255,255,0.1)]`}>
                      {formatMoney(netWorth, { spaced: true })}
                    </p>
                  </div>
                  <div className="pt-5 border-t border-white/10 grid grid-cols-2 gap-6">
                    <div><p className="text-[10px] md:text-xs text-slate-400 uppercase tracking-wider">Cash Available</p><p className="text-lg font-bold text-emerald-400 mt-1">{formatMoney(cashBalance, { spaced: true })}</p></div>
                    <div><p className="text-[10px] md:text-xs text-slate-400 uppercase tracking-wider">Invested Assets</p><p className="text-lg font-bold text-purple-400 mt-1">{formatMoney(assetValue, { spaced: true })}</p></div>
                  </div>
                </div>

                <div onClick={() => { setEditTransaction(null); setIsModalOpen(true); }} className="group cursor-pointer flex-1 p-4 md:p-8 rounded-2xl bg-gradient-to-br from-emerald-500/10 to-emerald-500/5 border border-dashed border-emerald-500/30 hover:border-emerald-500/60 transition-all duration-300 flex flex-row md:flex-col items-center justify-center gap-4 md:gap-4 text-center min-h-[80px] md:min-h-[180px]">
                  <div className="p-2 md:p-4 rounded-full bg-emerald-500/20 text-emerald-400 group-hover:scale-110 group-hover:bg-emerald-500 group-hover:text-white transition-all duration-300 shadow-lg shadow-emerald-500/10">
                    <Plus size={24} className="md:w-8 md:h-8" />
                  </div>
                  <div className="text-left md:text-center">
                    <h2 className="text-emerald-400 font-bold text-base md:text-lg group-hover:text-emerald-300">Add Transaction</h2>
                    <p className="text-slate-400 text-xs md:text-sm mt-0.5 md:mt-1 hidden xs:block">Income, Expense, or Investment</p>
                  </div>
                </div>
              </div>

              {/* RECENT ACTIVITY PREVIEW */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Recent Activity
                  </h2>
                  {recentActivity.length > 0 && (
                    <Link
                      to="?view=history"
                      className={`inline-flex items-center gap-1 text-xs font-semibold ${currentTheme.color} hover:opacity-80 transition-opacity`}
                    >
                      <span>View All</span>
                      <ArrowRight size={13} />
                    </Link>
                  )}
                </div>

                {recentActivity.length > 0 ? (
                  <div className="bg-slate-900/50 p-3.5 md:p-5 rounded-2xl border border-white/5">
                    <TransactionList
                      transactions={recentActivity}
                      onDelete={handleDeleteTransaction}
                      onEdit={handleEdit}
                    />
                  </div>
                ) : (
                  <div className="p-8 rounded-2xl bg-slate-900/40 border border-white/5 border-dashed flex flex-col items-center justify-center text-center gap-2">
                    <div className="p-2.5 rounded-xl bg-slate-800/80 text-slate-400">
                      <History size={18} />
                    </div>
                    <p className="text-sm font-medium text-slate-300">
                      No activity in {displayWalletName} yet
                    </p>
                    <p className="text-xs text-slate-400 max-w-xs">
                      Tap Add Transaction above to log your first income, expense, or investment.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* PER-WALLET BREAKDOWN CARDS (Home only) */}
          {isHome && walletBreakdowns.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Your Wallets
                </h2>
                <span className="text-xs text-slate-400">
                  {walletBreakdowns.length} Wallets
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {walletBreakdowns.map((w) => {
                  const IconComp = WALLET_ICON_MAP[w.iconName] || Wallet;
                  return (
                    <Link
                      key={w.id}
                      to={w.path}
                      className="group p-4 md:p-5 rounded-2xl bg-slate-900/60 hover:bg-slate-800/80 border border-white/5 hover:border-white/15 transition-all flex flex-col justify-between gap-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className={`p-2 rounded-xl ${w.bg || 'bg-white/10'} ${w.color || 'text-yellow-400'} shrink-0`}>
                            <IconComp size={16} />
                          </div>
                          <span className="font-semibold text-sm text-slate-200 truncate">
                            {w.label}
                          </span>
                        </div>
                        <ArrowRight size={15} className="text-slate-500 group-hover:text-slate-300 group-hover:translate-x-0.5 transition-all shrink-0" />
                      </div>

                      <div>
                        <p className={`text-xl md:text-2xl font-bold font-mono ${w.color || 'text-yellow-400'}`}>
                          {formatMoney(w.netWorth)}
                        </p>
                        <div className="flex items-center justify-between gap-2 mt-2 pt-2 border-t border-white/5 text-[11px] text-slate-400 font-mono">
                          <span>Cash: <strong className="text-emerald-400">{formatMoney(w.cashBalance)}</strong></span>
                          <span>Assets: <strong className="text-purple-400">{formatMoney(w.assetValue)}</strong></span>
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* VIEW 2: HISTORY (Individual wallets only) */}
      {activeView === 'history' && (
        <div className="w-full pb-20">
          <div className="flex flex-col md:flex-row items-center justify-between mb-5 gap-4">
            <h2 className="text-xl font-bold text-slate-200 self-start md:self-center">Transaction Ledger</h2>

            {/* FILTERS */}
            <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3 w-full md:w-auto">
              <div className="relative group w-full md:w-auto">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-emerald-400 transition-colors" />
                <input
                  type="text"
                  aria-label="Search transactions"
                  placeholder="Search..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="bg-slate-900 border border-white/10 rounded-full pl-10 pr-4 py-2 text-sm text-white focus:outline-none focus:border-emerald-500/50 w-full md:w-40 transition-all"
                />
              </div>

              <div className="flex flex-wrap gap-2 w-full md:w-auto">
                <div className="relative group flex-1 md:flex-none">
                  <Filter size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-emerald-400 transition-colors" />
                  <select
                    aria-label="Filter transactions by type or month"
                    value={activeFilter}
                    onChange={(e) => setActiveFilter(e.target.value)}
                    className="bg-slate-900 border border-white/10 rounded-full pl-10 pr-8 py-2 text-sm text-white focus:outline-none focus:border-emerald-500/50 appearance-none cursor-pointer hover:bg-slate-800 transition-all w-full md:w-auto"
                  >
                    <option value="All">All Types</option>
                    <optgroup label="Type">
                      <option value="income">Income</option>
                      <option value="expense">Expense</option>
                      <option value="investment">Investments</option>
                    </optgroup>
                    {uniqueMonths.length > 0 && (
                      <optgroup label="Month">
                        {uniqueMonths.map((month) => (
                          <option key={month} value={month}>{month}</option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>

                {isSignedIn && transactions.length > 0 && (
                  <button
                    type="button"
                    onClick={handleExportWalletTxt}
                    title="Export this wallet statement as .txt"
                    className="flex items-center justify-center gap-1.5 text-sm text-emerald-400 hover:text-emerald-300 bg-emerald-500/10 px-3.5 py-2 rounded-full border border-emerald-500/20 transition-all hover:bg-emerald-500/20 whitespace-nowrap"
                  >
                    <Download size={15} /> <span className="hidden sm:inline">Export .txt</span>
                  </button>
                )}

                <Link to="?view=investments" className="flex-1 md:flex-none flex items-center justify-center gap-2 text-sm text-purple-400 hover:text-purple-300 bg-purple-500/10 px-4 py-2 rounded-full border border-purple-500/20 transition-all hover:bg-purple-500/20 whitespace-nowrap">
                  <PieChart size={16} /> <span className="hidden sm:inline">View</span> Investments <ArrowRight size={14} />
                </Link>
              </div>
            </div>
          </div>

          {/* MOBILE TABS */}
          <div className="flex md:hidden bg-slate-900/50 p-1 rounded-xl mb-4 border border-white/5">
            <button
              onClick={() => setMobileListTab('income')}
              className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-medium transition-all ${mobileListTab === 'income' ? 'bg-emerald-500/20 text-emerald-400 shadow-sm' : 'text-slate-400 hover:text-slate-200'}`}
            >
              <TrendingUp size={16} /> Money In
            </button>
            <button
              onClick={() => setMobileListTab('expense')}
              className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-medium transition-all ${mobileListTab === 'expense' ? 'bg-red-500/20 text-red-400 shadow-sm' : 'text-slate-400 hover:text-slate-200'}`}
            >
              <TrendingDown size={16} /> Money Out
            </button>
          </div>

          {/* LISTS GRID */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* INCOME / PROFIT COLUMN */}
            <div className={`bg-slate-900/50 p-4 md:p-6 rounded-2xl border border-emerald-500/20 ${mobileListTab === 'expense' ? 'hidden md:block' : 'block'}`}>
              <h3 className="text-emerald-400 font-bold mb-4 uppercase tracking-wider text-xs flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-emerald-500"></div> Money In (Income / Profit)
              </h3>
              <TransactionList transactions={moneyIn} onDelete={handleDeleteTransaction} onEdit={handleEdit} />
              {moneyIn.length === 0 && <p className="text-slate-400 text-sm text-center py-4">No matching income found.</p>}
            </div>

            {/* EXPENSE / LOSS / DEPLOYED COLUMN */}
            <div className={`bg-slate-900/50 p-4 md:p-6 rounded-2xl border border-red-500/20 ${mobileListTab === 'income' ? 'hidden md:block' : 'block'}`}>
              <h3 className="text-red-400 font-bold mb-4 uppercase tracking-wider text-xs flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-red-500"></div> Money Out (Expense / Loss)
              </h3>
              <TransactionList transactions={expenses} onDelete={handleDeleteTransaction} onEdit={handleEdit} />
              {expenses.length === 0 && <p className="text-slate-400 text-sm text-center py-4">No matching expenses found.</p>}
            </div>
          </div>

          {hasMore && (
            <div className="mt-8 flex justify-center">
              <button
                onClick={loadMore}
                className="group flex items-center gap-2 px-6 py-3 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-all border border-white/5 hover:border-white/10 shadow-lg text-sm"
              >
                <span>Load More</span>
                <ChevronDown size={16} className="group-hover:translate-y-1 transition-transform" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* VIEW 3: INVESTMENTS (Individual wallets only) */}
      {activeView === 'investments' && (
        <Suspense
          fallback={
            <div className="flex py-20 items-center justify-center">
              <Loader className="animate-spin text-purple-400" size={32} />
            </div>
          }
        >
          <InvestmentView transactions={transactions} walletType={normalizedRouteWallet} onRefresh={fetchStats} />
        </Suspense>
      )}

      {/* VIEW 4: NOTES (Individual wallets only) */}
      {activeView === 'notes' && (
        <div className="p-12 text-center rounded-2xl bg-slate-800/30 border border-white/5 border-dashed max-w-2xl mx-auto mt-10">
          <p className="text-slate-400">Notes module coming soon...</p>
        </div>
      )}

      {isModalOpen && (
        <Suspense fallback={null}>
          <AddTransactionModal
            isOpen={isModalOpen}
            onClose={() => { setIsModalOpen(false); setEditTransaction(null); }}
            onSuccess={handleTransactionSuccess}
            activeWallet={normalizedRouteWallet}
            editData={editTransaction}
          />
        </Suspense>
      )}
    </div>
  );
};

export default Dashboard;