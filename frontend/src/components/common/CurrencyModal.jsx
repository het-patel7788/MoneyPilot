import React, { useState, useEffect } from 'react';
import ReactDOM from 'react-dom';
import {
  X,
  Check,
  Lock,
  Sparkles,
  Download,
  AlertTriangle,
  Loader,
  CheckCircle2,
  Globe
} from 'lucide-react';
import useAxios from '../../api/axios';
import { useCurrency } from '../../context/CurrencyContext';
import { useWallets } from '../../context/WalletContext';
import { CURRENCIES } from '../../utils/currency';
import { generateLedgerTxt, downloadTxtFile } from '../../utils/exportTxt';

const getLocalFilenameDate = () => {
  const d = new Date();
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}-${month}-${year}`;
};

const CurrencyModalContent = ({ isOnboarding }) => {
  const axios = useAxios();
  const { wallets } = useWallets();
  const {
    currency,
    currencyConfig,
    transactionCount,
    setAccountCurrency,
    resetAndSwitchCurrency,
    closeCurrencyModal
  } = useCurrency();

  const [selected, setSelected] = useState(currency || 'INR');
  const [confirmText, setConfirmText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [downloadingBackup, setDownloadingBackup] = useState(false);
  const [backupDone, setBackupDone] = useState(false);
  const [error, setError] = useState('');

  const isSwitching = !isOnboarding && selected !== currency;
  const requiresReset = isSwitching && transactionCount > 0;
  const isBusy = submitting || downloadingBackup;

  useEffect(() => {
    if (isOnboarding) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !isBusy) {
        closeCurrencyModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOnboarding, isBusy, closeCurrencyModal]);

  const handleSelectCurrency = (code) => {
    if (isBusy) return;
    setSelected(code);
    setError('');
    if (code === currency) {
      setConfirmText('');
    }
  };

  const handleDownloadBackup = async () => {
    if (downloadingBackup || submitting) return;
    setDownloadingBackup(true);
    setError('');
    setBackupDone(false);
    try {
      const res = await axios.get('/api/transaction');
      const allTxs = res.data?.data || [];
      const content = generateLedgerTxt({
        transactions: allTxs,
        wallets,
        currencyCode: currency,
        scopeLabel: 'All Wallets'
      });
      const filename = `MoneyPilot_Backup_${getLocalFilenameDate()}.txt`;
      downloadTxtFile(content, filename);
      setBackupDone(true);
    } catch (err) {
      console.error('Backup export failed:', err);
      setError('Could not export your backup right now. Please try again.');
    } finally {
      setDownloadingBackup(false);
    }
  };

  const handleConfirmCurrency = async () => {
    if (isBusy) return;
    setError('');
    setSubmitting(true);
    try {
      await setAccountCurrency(selected);
      if (!isOnboarding) {
        closeCurrencyModal();
      }
    } catch (err) {
      console.error('Currency update failed:', err);
      setError(err?.response?.data?.error || 'Could not save currency preference.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetAndSwitch = async () => {
    if (isBusy) return;
    if (confirmText.trim() !== 'RESET') {
      setError('Please type RESET in capital letters to confirm.');
      return;
    }

    setError('');
    setSubmitting(true);
    try {
      await resetAndSwitchCurrency(selected, confirmText.trim());
      closeCurrencyModal();
      // Full reload ensures Dashboard and any open /investment/:id page clear wiped data cleanly
      window.location.assign('/');
    } catch (err) {
      console.error('Currency reset failed:', err);
      setError(err?.response?.data?.error || 'Could not reset logs and switch currency.');
      setSubmitting(false);
    }
  };

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[99999] overflow-y-auto bg-black/75 backdrop-blur-sm"
      onClick={() => !isOnboarding && !isBusy && closeCurrencyModal()}
    >
      <div className="flex min-h-full items-end sm:items-center justify-center p-0 sm:p-4">
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-lg bg-[#0f172a] border-t sm:border border-white/10 rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden relative animate-in fade-in zoom-in-95 duration-150"
        >
          {/* Close button (hidden on mandatory first-time setup) */}
          {!isOnboarding && (
            <button
              type="button"
              disabled={isBusy}
              onClick={closeCurrencyModal}
              aria-label="Close currency modal"
              className="absolute top-4 right-4 text-slate-400 hover:text-white transition-colors disabled:opacity-50"
            >
              <X size={20} />
            </button>
          )}

          {/* Header */}
          <div className="p-5 sm:p-6 border-b border-white/5 flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 shrink-0">
              <Globe size={20} />
            </div>
            <div className="pr-6">
              <h2 className="text-lg font-bold text-white">
                {isOnboarding
                  ? transactionCount > 0
                    ? 'Confirm Your Existing Currency'
                    : 'Choose Your Account Currency'
                  : 'Account Currency'}
              </h2>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                {isOnboarding
                  ? transactionCount > 0
                    ? `We found ${transactionCount} existing transaction(s). Select the currency those records are already in—nothing will be deleted or changed.`
                    : 'MoneyPilot locks one currency per account so every balance and investment ledger stays exact. You can switch freely while you have 0 transactions.'
                  : `Currently locked to ${currencyConfig.name} (${currencyConfig.code} • ${currencyConfig.shortSymbol}).`}
              </p>
            </div>
          </div>

          {/* Body */}
          <div className="p-5 sm:p-6 space-y-5">
            {error && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
                {error}
              </div>
            )}

            {/* Currency Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {CURRENCIES.map((item) => {
                const isSelected = selected === item.code;
                const isCurrent = !isOnboarding && currency === item.code;

                return (
                  <button
                    key={item.code}
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleSelectCurrency(item.code)}
                    className={`relative p-3 rounded-xl border text-left transition-all disabled:opacity-60 ${
                      isSelected
                        ? 'bg-emerald-500/15 border-emerald-500/60 shadow-[0_0_15px_rgba(16,185,129,0.12)]'
                        : 'bg-slate-900/60 border-white/10 hover:border-white/25 hover:bg-slate-800/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`font-mono font-bold text-base ${
                          isSelected ? 'text-emerald-300' : 'text-white'
                        }`}
                      >
                        {item.shortSymbol}
                      </span>
                      {isSelected && (
                        <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center shrink-0">
                          <Check size={12} strokeWidth={3} />
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-bold text-slate-200 mt-1.5 flex items-center gap-1.5">
                      <span>{item.code}</span>
                      {isCurrent && (
                        <span className="text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-white/10 text-slate-300">
                          Active
                        </span>
                      )}
                    </p>
                    <p className="text-[10px] text-slate-400 truncate mt-0.5">{item.name}</p>
                  </button>
                );
              })}
            </div>

            {/* Pro Auto-Convert Notice (shown in management modal when logs exist) */}
            {!isOnboarding && transactionCount > 0 && (
              <div className="p-3.5 rounded-xl bg-indigo-500/10 border border-indigo-500/25 flex items-start gap-3">
                <Sparkles size={17} className="text-indigo-300 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs font-bold text-indigo-200">Live Currency Auto-Convert</p>
                    <span className="text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-indigo-300">
                      Pro • Coming Soon
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                    Converting existing logs automatically at live market rates is planned for a future Pro tier. On this version, switching currency with existing logs starts a fresh ledger.
                  </p>
                </div>
              </div>
            )}

            {/* Free Backup Option (when user has logs) */}
            {!isOnboarding && transactionCount > 0 && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-900/70 border border-white/10">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-200">Full Account Backup (.txt)</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Saves {transactionCount} record(s) across all wallets (month-wise + investments).
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleDownloadBackup}
                  className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/10 text-xs font-bold text-emerald-300 transition-colors disabled:opacity-50"
                >
                  {downloadingBackup ? (
                    <Loader size={14} className="animate-spin" />
                  ) : backupDone ? (
                    <CheckCircle2 size={14} />
                  ) : (
                    <Download size={14} />
                  )}
                  {downloadingBackup
                    ? 'Exporting...'
                    : backupDone
                      ? 'Backup Saved'
                      : 'Download .txt'}
                </button>
              </div>
            )}

            {/* Case 1: Mandatory Onboarding */}
            {isOnboarding && (
              <div className="space-y-3">
                <div className="flex items-start gap-2 text-[11px] text-slate-400 bg-white/5 p-3 rounded-xl border border-white/5">
                  <Lock size={14} className="text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    Once you log your first transaction, changing currency requires resetting your transaction history (with a downloadable <strong>.txt</strong> backup option).
                  </span>
                </div>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleConfirmCurrency}
                  className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                >
                  {submitting && <Loader size={16} className="animate-spin" />}
                  {submitting ? 'Saving...' : `Continue with ${selected}`}
                </button>
              </div>
            )}

            {/* Case 2: Management Modal — 0 transactions (Free instant switch) */}
            {!isOnboarding && transactionCount === 0 && (
              <div className="space-y-3">
                <p className="text-[11px] text-emerald-400/90 bg-emerald-500/10 border border-emerald-500/20 p-3 rounded-xl">
                  You have 0 transactions logged, so you can switch currency immediately with zero data loss.
                </p>
                <div className="flex gap-3">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={closeCurrencyModal}
                    className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-sm transition-colors disabled:opacity-50"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    disabled={isBusy || selected === currency}
                    onClick={handleConfirmCurrency}
                    className="flex-1 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {submitting && <Loader size={15} className="animate-spin" />}
                    {selected === currency
                      ? 'Already Active'
                      : submitting
                        ? 'Switching...'
                        : `Switch to ${selected}`}
                  </button>
                </div>
              </div>
            )}

            {/* Case 3: Management Modal — Logs exist & user selected a DIFFERENT currency */}
            {requiresReset && (
              <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 space-y-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle size={18} className="text-rose-400 shrink-0 mt-0.5" />
                  <p className="text-xs text-rose-200 leading-relaxed">
                    Switching from <strong>{currency}</strong> to <strong>{selected}</strong> will permanently delete all <strong>{transactionCount}</strong> transaction(s) and their uploaded receipts. Your custom wallets will stay intact. Download your <strong>.txt</strong> backup above first if you want to keep a copy.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-rose-300 uppercase tracking-wider block">
                    Type RESET to confirm
                  </label>
                  <input
                    type="text"
                    value={confirmText}
                    onChange={(e) => {
                      setConfirmText(e.target.value);
                      setError('');
                    }}
                    placeholder="RESET"
                    className="w-full p-2.5 rounded-xl bg-slate-950/70 border border-rose-500/30 text-sm text-white font-mono outline-none focus:border-rose-400"
                  />
                </div>

                <div className="flex gap-3 pt-1">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={closeCurrencyModal}
                    className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-sm transition-colors disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={isBusy || confirmText.trim() !== 'RESET'}
                    onClick={handleResetAndSwitch}
                    className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {submitting && <Loader size={15} className="animate-spin" />}
                    {submitting ? 'Resetting...' : `Reset & Switch`}
                  </button>
                </div>
              </div>
            )}

            {/* Case 4: Management Modal — Logs exist & current currency is still selected */}
            {!isOnboarding && transactionCount > 0 && selected === currency && (
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={closeCurrencyModal}
                  className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-sm transition-colors disabled:opacity-50"
                >
                  Done
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

const CurrencyModal = () => {
  const { showOnboardingModal, isCurrencyModalOpen } = useCurrency();

  if (!showOnboardingModal && !isCurrencyModalOpen) {
    return null;
  }

  return <CurrencyModalContent isOnboarding={showOnboardingModal} />;
};

export default CurrencyModal;