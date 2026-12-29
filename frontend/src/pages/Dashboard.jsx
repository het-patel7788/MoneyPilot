import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useLocation, Link, useNavigate } from 'react-router-dom';
import { useAuth } from "@clerk/clerk-react";
import useAxios from '../api/axios';
import { Plus, PieChart, ArrowRight, Loader, Search, Filter, ChevronDown, TrendingUp, TrendingDown, X } from 'lucide-react';
import TransactionList from '../components/transactions/TransactionList';
import AddTransactionModal from '../components/transactions/AddTransactionModal';
import InvestmentView from '../components/investments/InvestmentView';

const roundMoney = (val) => Math.round((Number(val) || 0) * 100) / 100;

const formatMonthLabel = (dateValue) => {
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('default', { month: 'short', year: 'numeric' });
};

const Dashboard = ({ walletType, walletLabel }) => {
  const { isLoaded, isSignedIn } = useAuth();
  const navigate = useNavigate();
  const axios = useAxios();

  const [netWorth, setNetWorth] = useState(0);
  const [cashBalance, setCashBalance] = useState(0);
  const [assetValue, setAssetValue] = useState(0);
  const [transactions, setTransactions] = useState([]);
  const [actionError, setActionError] = useState('');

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
  const activeView = searchParams.get('view') || 'dashboard';

  const normalizedRouteWallet = (walletType || 'home').toLowerCase();
  const apiWallet = normalizedRouteWallet === 'home' ? 'personal' : normalizedRouteWallet;
  const displayWalletName =
    normalizedRouteWallet === 'home'
      ? 'Pilot'
      : walletLabel || (normalizedRouteWallet.charAt(0).toUpperCase() + normalizedRouteWallet.slice(1));

  const themes = {
    home: { text: "Total Net Worth", color: "text-emerald-400" },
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

  // --- REDIRECT FIX ---
  useEffect(() => {
    if (isLoaded && isSignedIn) {
      const saved = localStorage.getItem('pendingTransaction');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          const rawWallet = (parsed.wallet || 'home').toLowerCase();
          const savedWallet = rawWallet === 'personal' ? 'home' : rawWallet;

          if (savedWallet !== normalizedRouteWallet) {
            const targetPath = savedWallet === 'home' ? '/' : `/${savedWallet}`;
            navigate(targetPath);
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

    // Cancel any previous in-flight wallet request to prevent race conditions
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

      const sortedTransactions = response.data.transactions.sort((a, b) => {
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
    } catch (error) {
      console.error("Error deleting transaction:", error);
      setActionError(error?.response?.data?.error || 'Could not delete transaction.');
      throw error;
    }
  };

  // --- COLLAPSED INVESTMENT FAMILIES + REGULAR LEDGER ROWS ---
  const { combinedLedger, uniqueMonths } = useMemo(() => {
    const regularRows = [];
    const familyMap = new Map();

    transactions.forEach((tx) => {
      const isInvestmentFamilyItem =
        tx.type === 'investment' || tx.category === 'Transfer' || tx.category === 'Trade';

      if (!isInvestmentFamilyItem) {
        regularRows.push(tx);
        return;
      }

      const familyKey = tx.rootId || tx._id;
      if (!familyMap.has(familyKey)) {
        familyMap.set(familyKey, []);
      }
      familyMap.get(familyKey).push(tx);
    });

    const investmentSummaries = [];

    familyMap.forEach((group, familyRootId) => {
      const sortedAsc = [...group].sort((a, b) => (a._id < b._id ? -1 : 1));
      const rootTx =
        sortedAsc.find((t) => t.type === 'investment' && !t.parentId) ||
        sortedAsc.find((t) => t._id === familyRootId) ||
        sortedAsc[0];

      if (!rootTx) return;

      const invested = Math.abs(rootTx.amount);
      const hasTransfer = group.some((t) => t.category === 'Transfer');
      const trades = group.filter((t) => t.category === 'Trade' || t.type === 'income');
      const returned = roundMoney(trades.reduce((acc, t) => acc + Math.abs(t.amount), 0));
      const activeItem = group.find((t) => t.type === 'investment' && t.status !== 'closed');
      const activeVal = activeItem ? Math.abs(activeItem.amount) : 0;
      const netPnL = roundMoney(returned + activeVal - invested);
      const isClosed = !activeItem;

      // Fresh outside-money investment with zero exits stays in View Investments until first exit
      if (netPnL === 0 && !hasTransfer && trades.length === 0) {
        return;
      }

      let latestDateMs = 0;
      let latestCreatedMs = 0;
      const monthSet = new Set();
      const textParts = [];

      group.forEach((item) => {
        const dMs = new Date(item.date || item.createdAt).getTime();
        const cMs = new Date(item.createdAt || item.date).getTime();
        if (dMs > latestDateMs) latestDateMs = dMs;
        if (cMs > latestCreatedMs) latestCreatedMs = cMs;
        const mLabel = formatMonthLabel(item.date || item.createdAt);
        if (mLabel) monthSet.add(mLabel);
        if (item.text) textParts.push(item.text.toLowerCase());
      });

      const ledgerColumn =
        netPnL > 0 ? 'in' : netPnL < 0 ? 'out' : (hasTransfer ? 'out' : 'in');

      investmentSummaries.push({
        _id: `inv-summary-${familyRootId}`,
        rootId: familyRootId,
        isInvestmentSummary: true,
        type: 'investment',
        category: 'Investment',
        text: rootTx.text,
        date: new Date(latestDateMs || Date.now()).toISOString(),
        createdAt: new Date(latestCreatedMs || Date.now()).toISOString(),
        imageUrl: rootTx.imageUrl || null,
        invested,
        returned,
        activeVal,
        netPnL,
        isClosed,
        hasTransfer,
        exitCount: trades.length,
        months: Array.from(monthSet),
        searchText: textParts.join(' '),
        ledgerColumn,
        amount: netPnL !== 0 ? netPnL : (hasTransfer ? -invested : 0)
      });
    });

    const combined = [...regularRows, ...investmentSummaries].sort((a, b) => {
      const dateA = new Date(a.date).getTime();
      const dateB = new Date(b.date).getTime();
      if (dateA !== dateB) return dateB - dateA;
      const timeA = new Date(a.createdAt || a.date).getTime();
      const timeB = new Date(b.createdAt || b.date).getTime();
      return timeB - timeA;
    });

    const monthList = [];
    const seenMonths = new Set();
    combined.forEach((item) => {
      const itemMonths = item.isInvestmentSummary ? item.months : [formatMonthLabel(item.date)];
      itemMonths.forEach((m) => {
        if (m && !seenMonths.has(m)) {
          seenMonths.add(m);
          monthList.push(m);
        }
      });
    });

    return { combinedLedger: combined, uniqueMonths: monthList };
  }, [transactions]);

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
          <p className="text-slate-500 animate-pulse text-sm">Loading Data...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="animate-fade-in w-full min-w-0 overflow-x-hidden pl-0 md:pl-6 mt-2">

      {/* HEADER */}
      <h1 className="text-3xl md:text-4xl font-bold mb-2 text-white">
        {displayWalletName} <span className={currentTheme.color}>Dashboard</span>
      </h1>
      <p className="text-gray-400 mb-6 md:mb-8 text-sm md:text-base">
        Welcome to your {normalizedRouteWallet === 'home' ? 'home' : displayWalletName.toLowerCase()} command center.
      </p>

      {actionError && (
        <div className="mb-6 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm flex items-center justify-between gap-3">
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

      {/* VIEW 1: DASHBOARD */}
      {activeView === 'dashboard' && (
        <div className="flex flex-col md:flex-row gap-4 md:gap-6 items-stretch">

          {/* NET WORTH CARD */}
          <div className="flex-1 p-6 md:p-8 rounded-2xl bg-[#1e293b] border border-white/5 shadow-xl flex flex-col justify-center">
            <h3 className="text-slate-400 text-xs md:text-sm font-medium uppercase tracking-wider">{currentTheme.text}</h3>
            <p className={`text-4xl md:text-5xl font-bold mt-2 ${currentTheme.color} drop-shadow-[0_0_15px_rgba(255,255,255,0.1)]`}>
              $ {netWorth.toLocaleString()}
            </p>
            <div className="mt-6 pt-6 border-t border-white/10 grid grid-cols-2 gap-4">
              <div><p className="text-[10px] md:text-xs text-slate-500 uppercase tracking-wider">Cash Available</p><p className="text-base md:text-lg font-bold text-emerald-400 mt-1">$ {cashBalance.toLocaleString()}</p></div>
              <div><p className="text-[10px] md:text-xs text-slate-500 uppercase tracking-wider">Invested Assets</p><p className="text-base md:text-lg font-bold text-purple-400 mt-1">$ {assetValue.toLocaleString()}</p></div>
            </div>
          </div>

          {/* ADD TRANSACTION BUTTON - COMPACT ON MOBILE */}
          <div onClick={() => { setEditTransaction(null); setIsModalOpen(true); }} className="group cursor-pointer flex-1 p-4 md:p-8 rounded-2xl bg-gradient-to-br from-emerald-500/10 to-emerald-500/5 border border-dashed border-emerald-500/30 hover:border-emerald-500/60 transition-all duration-300 flex flex-row md:flex-col items-center justify-center gap-4 md:gap-4 text-center min-h-[80px] md:min-h-[180px]">
            <div className="p-2 md:p-4 rounded-full bg-emerald-500/20 text-emerald-400 group-hover:scale-110 group-hover:bg-emerald-500 group-hover:text-white transition-all duration-300 shadow-lg shadow-emerald-500/10">
              <Plus size={24} className="md:w-8 md:h-8" />
            </div>
            <div className="text-left md:text-center">
              <h3 className="text-emerald-400 font-bold text-base md:text-lg group-hover:text-emerald-300">Add Transaction</h3>
              <p className="text-slate-500 text-xs md:text-sm mt-0.5 md:mt-1 hidden xs:block">Income, Expense, or Investment</p>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2: HISTORY */}
      {activeView === 'history' && (
        <div className="w-full pb-20">
          <div className="flex flex-col md:flex-row items-center justify-between mb-5 gap-4">
            <h3 className="text-xl font-bold text-slate-200 self-start md:self-center">Transaction Ledger</h3>

            {/* FILTERS */}
            <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3 w-full md:w-auto">
              <div className="relative group w-full md:w-auto">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 group-focus-within:text-emerald-400 transition-colors" />
                <input
                  type="text"
                  placeholder="Search..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="bg-slate-900 border border-white/10 rounded-full pl-10 pr-4 py-2 text-sm text-white focus:outline-none focus:border-emerald-500/50 w-full md:w-40 transition-all"
                />
              </div>

              <div className="flex gap-2 w-full md:w-auto">
                <div className="relative group flex-1 md:flex-none">
                  <Filter size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 group-focus-within:text-emerald-400 transition-colors" />
                  <select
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
              className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-medium transition-all ${mobileListTab === 'income' ? 'bg-emerald-500/20 text-emerald-400 shadow-sm' : 'text-slate-500 hover:text-slate-300'}`}
            >
              <TrendingUp size={16} /> Money In
            </button>
            <button
              onClick={() => setMobileListTab('expense')}
              className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-medium transition-all ${mobileListTab === 'expense' ? 'bg-red-500/20 text-red-400 shadow-sm' : 'text-slate-500 hover:text-slate-300'}`}
            >
              <TrendingDown size={16} /> Money Out
            </button>
          </div>

          {/* LISTS GRID */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* INCOME / PROFIT COLUMN */}
            <div className={`bg-slate-900/50 p-4 md:p-6 rounded-2xl border border-emerald-500/20 ${mobileListTab === 'expense' ? 'hidden md:block' : 'block'}`}>
              <h4 className="text-emerald-400 font-bold mb-4 uppercase tracking-wider text-xs flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-emerald-500"></div> Money In (Income / Profit)
              </h4>
              <TransactionList transactions={moneyIn} onDelete={handleDeleteTransaction} onEdit={handleEdit} />
              {moneyIn.length === 0 && <p className="text-slate-500 text-sm text-center py-4">No matching income found.</p>}
            </div>

            {/* EXPENSE / LOSS / DEPLOYED COLUMN */}
            <div className={`bg-slate-900/50 p-4 md:p-6 rounded-2xl border border-red-500/20 ${mobileListTab === 'income' ? 'hidden md:block' : 'block'}`}>
              <h4 className="text-red-400 font-bold mb-4 uppercase tracking-wider text-xs flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-red-500"></div> Money Out (Expense / Loss)
              </h4>
              <TransactionList transactions={expenses} onDelete={handleDeleteTransaction} onEdit={handleEdit} />
              {expenses.length === 0 && <p className="text-slate-500 text-sm text-center py-4">No matching expenses found.</p>}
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

      {/* VIEW 3: INVESTMENTS */}
      {activeView === 'investments' && (
        <InvestmentView transactions={transactions} walletType={normalizedRouteWallet} onRefresh={fetchStats} />
      )}

      {/* VIEW 4: NOTES */}
      {activeView === 'notes' && (
        <div className="p-12 text-center rounded-2xl bg-slate-800/30 border border-white/5 border-dashed max-w-2xl mx-auto mt-10">
          <p className="text-gray-500">Notes module coming soon...</p>
        </div>
      )}

      <AddTransactionModal
        isOpen={isModalOpen}
        onClose={() => { setIsModalOpen(false); setEditTransaction(null); }}
        onSuccess={handleTransactionSuccess}
        activeWallet={normalizedRouteWallet}
        editData={editTransaction}
      />
    </div>
  );
};

export default Dashboard;