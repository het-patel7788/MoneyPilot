import React, { useState, useEffect, useMemo } from 'react';
import ReactDOM from 'react-dom';
import { useAuth } from "@clerk/clerk-react";
import { useNavigate } from "react-router-dom";
import useAxios from '../../api/axios';
import axios from 'axios'; // Regular axios for external APIs (Cloudinary)
import {
  X,
  TrendingUp,
  TrendingDown,
  PiggyBank,
  Calendar,
  Tag,
  FileText,
  Wallet,
  Paperclip,
  Loader,
  CheckCircle,
  Lock
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { roundMoney, toLocalDateInput, localDateInputToISO } from '../../utils/ledgerHelpers';
import { useCurrency } from '../../context/CurrencyContext';
import { useWallets } from '../../context/WalletContext';

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const AddTransactionModal = ({ isOpen, onClose, onSuccess, activeWallet, editData }) => {
  const { isSignedIn } = useAuth();
  const navigate = useNavigate();
  const securedAxios = useAxios(); // For internal API calls
  const { currencyConfig } = useCurrency();
  const { wallets } = useWallets();

  const isEditingExisting = Boolean(editData && editData._id);
  const isOverviewMode = (activeWallet || 'home').toLowerCase() === 'home';

  const selectableWallets = useMemo(
    () => wallets.filter((w) => w.id !== 'home'),
    [wallets]
  );

  const [type, setType] = useState('expense');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(() => toLocalDateInput());
  const [initialEditDate, setInitialEditDate] = useState('');
  const [category, setCategory] = useState('');
  const [selectedWallet, setSelectedWallet] = useState('personal');

  const [deductFromWallet, setDeductFromWallet] = useState(false);
  const [imageFile, setImageFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [receiptRemoved, setReceiptRemoved] = useState(false);
  const [guestReceiptNotice, setGuestReceiptNotice] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // RESET LOGIC
  useEffect(() => {
    if (isOpen) {
      setImageFile(null);
      setReceiptRemoved(false);
      setGuestReceiptNotice(false);
      setError('');

      const rawTarget = (editData?.wallet || activeWallet || 'personal').toLowerCase();
      const resolvedInitialWallet =
        rawTarget === 'home' || rawTarget === 'all' || rawTarget === 'overview'
          ? 'personal'
          : rawTarget;
      setSelectedWallet(resolvedInitialWallet);

      if (editData) {
        setType(editData.type || 'expense');
        setAmount(editData.amount ? String(Math.abs(editData.amount)) : '');
        setDescription(editData.text || '');
        setCategory(editData.category || '');
        const safeDate = toLocalDateInput(editData.date);
        setDate(safeDate);
        setInitialEditDate(safeDate);
        setDeductFromWallet(Boolean(editData.deductFromWallet));
        setPreview(editData.imageUrl || null);
      } else {
        const todayLocal = toLocalDateInput();
        setType('expense');
        setAmount('');
        setDescription('');
        setCategory('');
        setDate(todayLocal);
        setInitialEditDate('');
        setDeductFromWallet(false);
        setPreview(null);
      }
      setLoading(false);
      setUploading(false);
    }
  }, [isOpen, editData, activeWallet]);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !loading && !uploading) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, loading, uploading, onClose]);

  // Clean up preview URL
  useEffect(() => {
    return () => {
      if (preview && preview.startsWith('blob:')) {
        URL.revokeObjectURL(preview);
      }
    };
  }, [preview]);

  const modes = {
    income: { label: 'Income', color: 'text-emerald-400', bg: 'bg-emerald-500/10', border: 'border-emerald-500/20', icon: TrendingUp, placeholder: 'Salary, Freelance...' },
    expense: { label: 'Expense', color: 'text-red-400', bg: 'bg-red-500/10', border: 'border-red-500/20', icon: TrendingDown, placeholder: 'Food, Rent...' },
    investment: { label: 'Investment', color: 'text-purple-400', bg: 'bg-purple-500/10', border: 'border-purple-500/20', icon: PiggyBank, placeholder: 'Stocks, Crypto...' }
  };
  const currentMode = modes[type] || modes.expense;

  const selectedWalletObj = selectableWallets.find((w) => w.id === selectedWallet);

  const handleFileSelect = (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file) {
      if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
        setError('Only JPG, PNG, or WebP images are allowed.');
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        setError('File is too large. Max size is 5MB.');
        return;
      }
      setError('');
      setImageFile(file);
      setReceiptRemoved(false);
      setPreview(URL.createObjectURL(file));
    }
  };

  const handleRemoveReceipt = () => {
    setImageFile(null);
    setPreview(null);
    setReceiptRemoved(true);
  };

  const handleGuestSignInRedirect = () => {
    const parsedAmount = parseFloat(amount);
    if ((Number.isFinite(parsedAmount) && parsedAmount > 0) || description.trim()) {
      const pendingData = {
        amount: Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : '',
        text: description,
        type,
        category,
        date,
        deductFromWallet,
        wallet: selectedWallet
      };
      localStorage.setItem('pendingTransaction', JSON.stringify(pendingData));
    }
    onClose();
    navigate('/sign-in');
  };

  const uploadImage = async () => {
    if (!imageFile) return editData?.imageUrl || null;
    try {
      setUploading(true);
      const sigRes = await securedAxios.get('/api/upload/signature');
      const { signature, timestamp, folder, allowedFormats, apiKey, cloudName } = sigRes.data;

      const formData = new FormData();
      formData.append('file', imageFile);
      formData.append('api_key', apiKey);
      formData.append('timestamp', timestamp);
      formData.append('signature', signature);
      formData.append('folder', folder);
      if (allowedFormats) {
        formData.append('allowed_formats', allowedFormats);
      }

      const cloudRes = await axios.post(
        `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
        formData
      );
      return cloudRes.data.secure_url;
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const parsedAmount = parseFloat(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Please enter a valid amount greater than 0.');
      return;
    }

    // --- 1. GUEST HANDLING ---
    if (!isSignedIn) {
      const pendingData = {
        amount: parsedAmount,
        text: description,
        type: type,
        category: category,
        date: date,
        deductFromWallet: deductFromWallet,
        wallet: selectedWallet
      };
      localStorage.setItem('pendingTransaction', JSON.stringify(pendingData));

      onClose();
      navigate('/sign-in');
      return;
    }

    if (loading || uploading) return;
    setLoading(true);

    try {
      let uploadedImageUrl = receiptRemoved ? null : (editData?.imageUrl || null);
      if (imageFile) {
        try {
          uploadedImageUrl = await uploadImage();
        } catch (uploadErr) {
          console.error('Upload failed:', uploadErr);
          setError('Receipt upload failed. Please try again or remove the image.');
          return;
        }
      }

      // Wallet Resolution
      const resolvedWallet = (editData && editData.wallet) ? editData.wallet : selectedWallet;
      const targetWallet =
        !resolvedWallet || resolvedWallet === 'home' || resolvedWallet === 'all' || resolvedWallet === 'overview'
          ? 'personal'
          : resolvedWallet;

      let finalAmount = roundMoney(Math.abs(parsedAmount));
      if (type === 'expense') finalAmount = -finalAmount;

      // Local-timezone-safe Date Handling
      const todayLocalStr = toLocalDateInput();
      let finalDate;
      if (isEditingExisting && date === initialEditDate && editData?.date) {
        finalDate = editData.date;
      } else if (!isEditingExisting && date === todayLocalStr) {
        finalDate = new Date().toISOString();
      } else {
        finalDate = localDateInputToISO(date);
      }

      const payload = {
        text: description || currentMode.label,
        amount: finalAmount,
        wallet: targetWallet,
        category: type === 'investment' ? 'Investment' : (category || 'General'),
        date: finalDate,
        type: type,
        deductFromWallet: !isEditingExisting && type === 'investment' ? deductFromWallet : false,
        imageUrl: uploadedImageUrl
      };

      if (isEditingExisting) {
        await securedAxios.put(`/api/transaction/${editData._id}`, payload);
      } else {
        await securedAxios.post('/api/transaction', payload);
      }

      onSuccess();
      onClose();
    } catch (err) {
      console.error('Failed to save:', err);
      setError(err?.response?.data?.error || 'Failed to save transaction. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[99999] overflow-y-auto bg-black/60 backdrop-blur-sm"
      onClick={() => !loading && !uploading && onClose()}
    >
      <div className="flex min-h-full items-end sm:items-center justify-center p-0 sm:p-4 text-center">
        <motion.div
          initial={{ opacity: 0, y: 50, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 50, scale: 0.95 }}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-md bg-[#0f172a] border-t sm:border border-white/10 rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden relative text-left"
        >
          <button
            onClick={onClose}
            disabled={loading || uploading}
            className="absolute top-4 right-4 text-slate-400 hover:text-white transition-colors z-10 disabled:opacity-50"
          >
            <X size={20} />
          </button>

          <div className="p-4 text-center border-b border-white/5">
            <h2 className="text-white font-bold">
              {isEditingExisting
                ? 'Edit Transaction'
                : isOverviewMode
                  ? 'Quick Add Transaction'
                  : 'New Transaction'}
            </h2>
          </div>

          <div className="flex border-b border-white/10">
            {Object.keys(modes).map((modeKey) => {
              const mode = modes[modeKey];
              const isActive = type === modeKey;
              const isDisabledTab =
                isEditingExisting &&
                ((editData.type === 'investment' && modeKey !== 'investment') ||
                  (editData.type !== 'investment' && modeKey === 'investment'));

              return (
                <button
                  key={modeKey}
                  type="button"
                  disabled={isDisabledTab}
                  onClick={() => setType(modeKey)}
                  className={`flex-1 flex items-center justify-center gap-2 py-3 md:py-4 text-xs md:text-sm font-medium transition-all duration-300 relative ${
                    isDisabledTab
                      ? 'text-slate-700 cursor-not-allowed'
                      : isActive
                        ? 'text-white'
                        : 'text-slate-500 hover:text-slate-300'
                  }`}
                >
                  <mode.icon size={16} className={`md:w-[18px] md:h-[18px] ${isActive ? mode.color : ''}`} />
                  {mode.label}
                  {isActive && <motion.div layoutId="active-tab" className={`absolute bottom-0 left-0 right-0 h-0.5 ${mode.bg.replace('/10', '')}`} />}
                </button>
              );
            })}
          </div>

          <form onSubmit={handleSubmit} className="p-4 md:p-6 space-y-4 md:space-y-5">
            {error && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs">
                {error}
              </div>
            )}

            {/* DESTINATION WALLET BANNER (Top of Quick Add from Home) */}
            {isOverviewMode && !isEditingExisting && selectableWallets.length > 0 && (
              <div className="p-3 rounded-xl bg-teal-500/10 border border-teal-500/25 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-teal-300 flex items-center gap-1.5">
                    <Wallet size={13} /> Saving To Wallet
                  </label>
                  {selectedWallet === 'personal' && (
                    <span className="text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-teal-500/20 border border-teal-400/30 text-teal-200">
                      Default
                    </span>
                  )}
                </div>

                <select
                  value={selectedWallet}
                  onChange={(e) => setSelectedWallet(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-900/90 border border-white/10 text-sm font-semibold text-white outline-none focus:border-teal-400 cursor-pointer [&>option]:bg-slate-900 [&>option]:text-white"
                >
                  {selectableWallets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.label}{w.id === 'personal' ? ' (Default)' : ''}
                    </option>
                  ))}
                </select>

                <p className="text-[11px] text-slate-400 leading-snug">
                  {selectedWallet === 'personal'
                    ? 'Quick Add saves to Personal unless you pick another wallet above.'
                    : `Saving directly to your ${selectedWalletObj?.label || selectedWallet} wallet.`}
                </p>
              </div>
            )}

            <div className="space-y-2">
              <label className="text-xs font-medium text-slate-400 uppercase tracking-wider">Amount ({currencyConfig.code})</label>
              <div className={`relative flex items-center p-4 rounded-xl border ${currentMode.bg} ${currentMode.border}`}>
                <span className={`text-2xl font-bold mr-2 shrink-0 ${currentMode.color}`}>{currencyConfig.shortSymbol}</span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  autoFocus
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0.00"
                  className="w-full bg-transparent text-3xl font-bold text-white placeholder-white/20 outline-none"
                />

                {/* IMAGE UPLOAD BUTTON (Guests see sign-in prompt instead of file picker) */}
                <div className="shrink-0 ml-2 relative">
                  {isSignedIn ? (
                    <>
                      <label className={`cursor-pointer flex items-center justify-center w-10 h-10 rounded-full transition-all ${preview ? 'bg-white/10 text-emerald-400 ring-2 ring-emerald-500/50' : 'bg-black/20 text-slate-400 hover:bg-black/40 hover:text-white'}`}>
                        <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleFileSelect} />
                        {preview ? (
                          <div className="relative w-full h-full rounded-full overflow-hidden">
                            <img src={preview} alt="Receipt" className="w-full h-full object-cover opacity-80 hover:opacity-100" />
                            <div className="absolute inset-0 flex items-center justify-center bg-black/40">
                              <CheckCircle size={16} className="text-emerald-400 drop-shadow-md" />
                            </div>
                          </div>
                        ) : (
                          <Paperclip size={20} />
                        )}
                      </label>
                      {preview && !loading && !uploading && (
                        <button
                          type="button"
                          onClick={handleRemoveReceipt}
                          title="Remove receipt"
                          className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-slate-900 border border-white/20 text-slate-300 hover:text-rose-400 flex items-center justify-center"
                        >
                          <X size={12} />
                        </button>
                      )}
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setGuestReceiptNotice(true)}
                      title="Sign in to attach receipts"
                      className="relative flex items-center justify-center w-10 h-10 rounded-full bg-black/20 text-slate-400 hover:bg-black/40 hover:text-amber-300 transition-all"
                    >
                      <Paperclip size={19} />
                      <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-slate-900 border border-amber-500/40 text-amber-400 flex items-center justify-center">
                        <Lock size={9} />
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {/* GUEST RECEIPT SIGN-IN NOTICE */}
              {!isSignedIn && guestReceiptNotice && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-3">
                  <p className="text-xs text-amber-200">
                    Please sign in to attach receipts.
                  </p>
                  <button
                    type="button"
                    onClick={handleGuestSignInRedirect}
                    className="shrink-0 px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition-colors"
                  >
                    Sign In
                  </button>
                </div>
              )}
            </div>

            {/* INVESTMENT TOGGLE (Shown on creation only) */}
            <AnimatePresence>
              {type === 'investment' && !isEditingExisting && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden"
                >
                  <div
                    onClick={() => setDeductFromWallet(!deductFromWallet)}
                    className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer transition-all ${deductFromWallet ? 'bg-indigo-500/20 border-indigo-500/50' : 'bg-slate-800/50 border-white/5'}`}
                  >
                    <div className="flex items-center gap-3">
                      <div className={`p-2 rounded-full ${deductFromWallet ? 'bg-indigo-500 text-white' : 'bg-slate-700 text-slate-400'}`}>
                        <Wallet size={18} />
                      </div>
                      <div>
                        <p className={`text-sm font-bold ${deductFromWallet ? 'text-indigo-300' : 'text-slate-300'}`}>
                          {deductFromWallet ? 'Using Inside Money' : 'Using Outside Money'}
                        </p>
                        <p className="text-[10px] text-slate-500">
                          {deductFromWallet ? 'Deduct from Dashboard Balance' : 'Cash from pocket / External'}
                        </p>
                      </div>
                    </div>
                    <div className={`w-10 h-5 rounded-full relative transition-colors ${deductFromWallet ? 'bg-indigo-500' : 'bg-slate-700'}`}>
                      <div className={`absolute top-1 left-1 w-3 h-3 bg-white rounded-full transition-transform ${deductFromWallet ? 'translate-x-5' : 'translate-x-0'}`} />
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-xs text-slate-400">Date</label>
                <div className="flex items-center gap-2 p-3 rounded-lg bg-white/5 border border-white/10">
                  <Calendar size={16} className="text-slate-400" />
                  <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full bg-transparent text-sm text-white outline-none [color-scheme:dark]" />
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-xs text-slate-400">Category</label>
                <div className="flex items-center gap-2 p-3 rounded-lg bg-white/5 border border-white/10">
                  <Tag size={16} className="text-slate-400" />
                  <input
                    type="text"
                    value={type === 'investment' ? 'Investment' : category}
                    disabled={type === 'investment'}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="General"
                    className="w-full bg-transparent text-sm text-white outline-none disabled:text-slate-400"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs text-slate-400">Description</label>
              <div className="flex items-center gap-2 p-3 rounded-lg bg-white/5 border border-white/10">
                <FileText size={16} className="text-slate-400" />
                <input type="text" value={description} onChange={(e) => setDescription(e.target.value)} placeholder={currentMode.placeholder} className="w-full bg-transparent text-sm text-white outline-none" />
              </div>
            </div>

            <button
              type="submit"
              disabled={!amount || loading || uploading}
              className={`w-full py-3 rounded-xl font-bold text-white shadow-lg transition-all transform active:scale-95 flex items-center justify-center gap-2 ${!amount || loading || uploading ? 'opacity-50 cursor-not-allowed bg-slate-700' : `${currentMode.bg.replace('/10', '')} hover:brightness-110`}`}
            >
              {loading ? <Loader className="animate-spin" size={20} /> : null}
              {loading ? (uploading ? 'Uploading Image...' : 'Saving...') : (isEditingExisting ? 'Update Transaction' : `Add ${currentMode.label}`)}
            </button>
          </form>
        </motion.div>
      </div>
    </div>,
    document.body
  );
};

export default AddTransactionModal;