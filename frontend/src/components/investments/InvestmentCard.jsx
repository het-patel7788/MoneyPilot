import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { History, X, CheckCircle, Loader, FileText, Clock, ChevronDown, AlertTriangle } from 'lucide-react';
import ReactDOM from 'react-dom';
import useAxios from '../../api/axios';
import { formatDate } from '../../utils/formatDate';

const roundMoney = (val) => Math.round((Number(val) || 0) * 100) / 100;

const InvestmentCard = ({ transaction, onSuccess, onViewHistory }) => {
  const axios = useAxios();
  const [currentVal, setCurrentVal] = useState('');
  const [isExpanded, setIsExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showReceipt, setShowReceipt] = useState(false);

  // Source of Truth: Dollar Amount (always rounded to 2 decimals)
  const [exitAmount, setExitAmount] = useState(0);

  useEffect(() => {
    if (!showReceipt) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setShowReceipt(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showReceipt]);

  const investedAmount = Math.abs(transaction.amount);
  const parsedCurrent = parseFloat(currentVal);
  const hasValidInput = currentVal !== '' && Number.isFinite(parsedCurrent) && parsedCurrent >= 0;
  const currentTotal = hasValidInput ? roundMoney(parsedCurrent) : 0;
  const isZeroWriteOff = hasValidInput && currentTotal === 0;

  // Profit Logic
  const profit = roundMoney(currentTotal - investedAmount);
  const percent = hasValidInput && investedAmount > 0
    ? ((profit / investedAmount) * 100).toFixed(1)
    : '0.0';
  const isProfit = profit >= 0;

  // Derived Math
  const remainingAmount = roundMoney(Math.max(0, currentTotal - exitAmount));
  const sliderPercent = currentTotal > 0 ? (exitAmount / currentTotal) * 100 : 0;

  // --- HANDLERS ---

  const handleSliderChange = (e) => {
    const newPercent = parseFloat(e.target.value);
    const newAmount = roundMoney(currentTotal * (newPercent / 100));
    setExitAmount(Math.min(currentTotal, Math.max(0, newAmount)));
    setError('');
  };

  const handleAmountChange = (e) => {
    const raw = e.target.value;
    if (raw === '') {
      setExitAmount(0);
      setError('');
      return;
    }
    let val = parseFloat(raw);
    if (!Number.isFinite(val) || val < 0) val = 0;
    if (val > currentTotal) val = currentTotal;
    setExitAmount(roundMoney(val));
    setError('');
  };

  const getStrategyText = () => {
    if (exitAmount <= 0) return "Adjust slider or type amount to decide strategy.";
    if (exitAmount >= currentTotal) return `Full Exit. Converting $${currentTotal.toLocaleString()} to Cash.`;
    if (Math.abs(exitAmount - investedAmount) < 10) return `Risk-Free Mode. Recovering exactly your original $${investedAmount.toLocaleString()}.`;
    return `Withdrawing $${exitAmount.toLocaleString()}. Leaving $${remainingAmount.toLocaleString()} active.`;
  };

  // --- EXECUTE STRATEGY (NORMAL OR $0 WRITE-OFF) ---
  const handleExecute = async () => {
    if (loading || !hasValidInput) return;
    if (!isZeroWriteOff && (exitAmount <= 0 || currentTotal <= 0)) return;

    setLoading(true);
    setError('');
    try {
      await axios.post('/api/transaction/withdraw', {
        originalId: transaction._id,
        withdrawAmount: isZeroWriteOff ? 0 : exitAmount,
        remainingAmount: isZeroWriteOff ? 0 : remainingAmount,
        totalValue: isZeroWriteOff ? 0 : currentTotal,
        isWriteOff: isZeroWriteOff
      });

      setIsExpanded(false);
      onSuccess();
    } catch (err) {
      console.error("Execution failed", err);
      setError(err?.response?.data?.error || 'Failed to execute strategy. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <motion.div
        layout
        transition={{ layout: { duration: 0.3 } }}
        className="relative w-full bg-[#1e1b4b] border border-indigo-500/30 rounded-2xl p-4 sm:p-5 shadow-2xl overflow-hidden group"
      >
        <div className="absolute top-0 right-0 w-32 h-32 bg-indigo-500/10 blur-[50px] rounded-full pointer-events-none" />

        {/* HEADER */}
        <div className="flex justify-between items-start gap-3 mb-5 sm:mb-6 relative z-10">
          <div className="flex-1 min-w-0">
            <h3 className="text-white font-bold text-base sm:text-lg flex items-center gap-2 truncate">
              <span className="truncate">{transaction.text}</span>
              {transaction.parentId && <History size={14} className="text-slate-500 shrink-0" />}
            </h3>
            <p className="text-indigo-300/60 text-[10px] sm:text-xs uppercase tracking-wider font-semibold mt-0.5">
              {formatDate(transaction.date)}
            </p>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* 1. RECEIPT BUTTON */}
            {transaction.imageUrl && (
              <button
                onClick={() => setShowReceipt(true)}
                className="p-1.5 sm:p-2 rounded-lg bg-indigo-500/10 text-indigo-300 border border-indigo-500/20 hover:bg-indigo-500/30 transition-colors"
                title="View Original Buy Receipt"
              >
                <FileText size={14} />
              </button>
            )}

            {/* 2. HISTORY / MANAGE BUTTON */}
            <button
              onClick={onViewHistory}
              className="p-1.5 sm:p-2 rounded-lg bg-indigo-500/10 text-indigo-300 border border-indigo-500/20 hover:bg-indigo-500/30 transition-colors"
              title="View Full Lifecycle & Manage Investment"
            >
              <Clock size={14} />
            </button>

            {/* 3. BADGE */}
            <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-indigo-500/20 border border-indigo-500/30 text-indigo-300 text-[10px] font-bold whitespace-nowrap">
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-pulse"></span>
              <span className="hidden sm:inline">ACTIVE</span>
            </div>
          </div>
        </div>

        {/* INPUTS */}
        <div className="flex flex-col sm:flex-row sm:items-end gap-3 sm:gap-4 relative z-10">

          {/* Invested Box */}
          <div className="flex-1 space-y-1">
            <label className="text-[10px] text-slate-400 uppercase font-bold tracking-widest block">Invested</label>
            <div className="p-3 bg-slate-900/50 rounded-xl border border-white/5 text-slate-300 font-mono text-base font-bold">
              ${investedAmount.toLocaleString()}
            </div>
          </div>

          {/* Connector — desktop only */}
          <div className="hidden sm:flex items-center pb-3">
            <div className={`h-[2px] w-6 transition-colors duration-500 ${hasValidInput ? (isProfit ? 'bg-emerald-500' : 'bg-red-500') : 'bg-slate-700'}`} />
          </div>

          {/* Current Value Box */}
          <div className="flex-1 space-y-1">
            <div className="flex items-center justify-between">
              <label className="text-[10px] text-indigo-400 uppercase font-bold tracking-widest">Current Value</label>
              {hasValidInput && (
                <motion.span
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                    isProfit ? 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10' : 'text-red-400 border-red-500/30 bg-red-500/10'
                  }`}
                >
                  {isProfit ? '+' : ''}{percent}%
                </motion.span>
              )}
            </div>
            <div className={`relative p-3 bg-slate-900 rounded-xl border transition-all duration-300 ${
              hasValidInput
                ? isProfit ? 'border-emerald-500/50 shadow-[0_0_15px_rgba(16,185,129,0.1)]' : 'border-red-500/50'
                : 'border-indigo-500/30'
            }`}>
              <span className="absolute left-3 top-3.5 text-slate-500 font-mono">$</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={currentVal}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val !== '' && parseFloat(val) < 0) return;
                  setCurrentVal(val);
                  setExitAmount(0);
                  setError('');
                }}
                disabled={isExpanded || loading}
                placeholder="enter current value..."
                className="w-full bg-transparent pl-5 font-mono text-base font-bold text-white outline-none"
              />
            </div>
          </div>

          {/* Expand / proceed button */}
          <div className="sm:pb-0">
            <button
              onClick={() => { setIsExpanded(!isExpanded); setError(''); }}
              disabled={!hasValidInput || loading}
              className={`w-full sm:w-auto px-5 py-3 flex justify-center items-center gap-2 rounded-xl transition-all duration-300 font-bold text-sm ${
                hasValidInput
                  ? isExpanded
                    ? 'bg-indigo-500 text-white'
                    : isZeroWriteOff
                      ? 'bg-rose-600 text-white hover:bg-rose-500 active:scale-95'
                      : 'bg-white text-indigo-900 hover:brightness-110 active:scale-95'
                  : 'bg-slate-800 text-slate-600 cursor-not-allowed'
              }`}
            >
              {isExpanded ? <X size={18} /> : (
                <>
                  <span>{isZeroWriteOff ? 'Write Off' : 'Proceed'}</span>
                  <ChevronDown size={16} className={hasValidInput ? 'animate-bounce' : ''} />
                </>
              )}
            </button>
          </div>
        </div>

        {/* STRATEGY PANEL */}
        <AnimatePresence>
          {isExpanded && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="mt-4 sm:mt-6 pt-4 sm:pt-6 border-t border-white/10"
            >
              <div className="space-y-5 sm:space-y-6">
                {error && (
                  <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs text-center">
                    {error}
                  </div>
                )}

                {isZeroWriteOff ? (
                  <div className="space-y-4">
                    <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-3">
                      <AlertTriangle size={20} className="text-rose-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-sm font-bold text-rose-300">Write Off as 100% Loss?</p>
                        <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                          This closes <strong>{transaction.text}</strong> with <strong>$0</strong> cash returned and moves it to the Closed archive.
                        </p>
                      </div>
                    </div>

                    <button
                      onClick={handleExecute}
                      disabled={loading}
                      className="w-full py-3 sm:py-4 rounded-xl font-bold flex items-center justify-center gap-2 transition-all bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-500/20 disabled:opacity-50"
                    >
                      {loading ? <Loader className="animate-spin" size={18} /> : <CheckCircle size={18} />}
                      <span className="text-sm sm:text-base">{loading ? 'Closing Position...' : 'Confirm Write-Off ($0)'}</span>
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="text-center px-2">
                      <p className="text-indigo-300 text-xs sm:text-sm font-medium animate-pulse">{getStrategyText()}</p>
                    </div>

                    <div className="px-1 sm:px-2">
                      <input
                        type="range"
                        min="0"
                        max="100"
                        step="0.1"
                        value={sliderPercent}
                        onChange={handleSliderChange}
                        className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                      {/* 1. WITHDRAW INPUT */}
                      <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3">
                        <label className="text-[9px] sm:text-[10px] text-emerald-400 font-bold uppercase tracking-widest block mb-1">Withdraw Amount</label>
                        <div className="relative">
                          <span className="absolute left-0 text-emerald-500 font-bold">$</span>
                          <input
                            type="number"
                            min="0"
                            max={currentTotal}
                            step="0.01"
                            value={exitAmount > 0 ? exitAmount : ''}
                            onChange={handleAmountChange}
                            placeholder="0"
                            className="w-full bg-transparent pl-3.5 text-white font-bold text-sm sm:text-base outline-none"
                          />
                        </div>
                      </div>

                      {/* 2. LEFT ACTIVE */}
                      <div className="bg-slate-800/50 border border-white/5 rounded-xl p-3">
                        <label className="text-[9px] sm:text-[10px] text-slate-400 font-bold uppercase tracking-widest block mb-1">Left Active</label>
                        <div className="text-slate-300 font-bold text-sm sm:text-base">
                          ${remainingAmount.toLocaleString()}
                        </div>
                      </div>
                    </div>

                    <button
                      onClick={handleExecute}
                      disabled={exitAmount <= 0 || loading}
                      className={`w-full py-3 sm:py-4 rounded-xl font-bold flex items-center justify-center gap-2 transition-all ${exitAmount > 0 ? 'bg-emerald-500 hover:bg-emerald-600 text-white shadow-lg shadow-emerald-500/20' : 'bg-slate-800 text-slate-500 cursor-not-allowed'}`}
                    >
                      {loading ? <Loader className="animate-spin" size={18} /> : <CheckCircle size={18} />}
                      <span className="text-sm sm:text-base">{loading ? 'Executing Strategy...' : 'Confirm Strategy'}</span>
                    </button>
                  </>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>

      {/* RECEIPT POPUP */}
      {showReceipt && ReactDOM.createPortal(
        <div
          className="fixed inset-0 z-[99999] bg-black/95 backdrop-blur-xl flex items-center justify-center p-4 sm:p-8 animate-in fade-in duration-200"
          onClick={() => setShowReceipt(false)}
        >
          <button
            onClick={() => setShowReceipt(false)}
            className="absolute top-6 right-6 sm:top-8 sm:right-8 text-slate-400 hover:text-white transition-colors bg-white/10 p-3 rounded-full hover:bg-white/20 z-50"
          >
            <X size={24} />
          </button>

          <img
            src={transaction.imageUrl}
            alt="Receipt"
            className="max-w-full max-h-[85vh] rounded-lg shadow-2xl border border-white/10 object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>,
        document.body
      )}
    </>
  );
};

export default InvestmentCard;