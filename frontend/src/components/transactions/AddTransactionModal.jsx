import React, { useState, useEffect } from 'react';
import ReactDOM from 'react-dom';
import { useAuth } from "@clerk/clerk-react";
import { useNavigate } from "react-router-dom";
import useAxios from '../../api/axios';
import axios from 'axios'; // Regular axios for external APIs (Cloudinary)
import { X, TrendingUp, TrendingDown, PiggyBank, Calendar, Tag, FileText, Wallet, Paperclip, Loader, CheckCircle } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

// Format a Date or ISO string into local YYYY-MM-DD (avoids UTC off-by-one shifts in IST)
const toLocalDateInput = (value) => {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value;
  }
  const d = value ? new Date(value) : new Date();
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

// Convert a local YYYY-MM-DD string to a noon-local ISO string so its calendar date never shifts across timezones
const localDateInputToISO = (dateStr) => {
  const parts = String(dateStr || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    return new Date().toISOString();
  }
  const [year, month, day] = parts;
  return new Date(year, month - 1, day, 12, 0, 0).toISOString();
};

const AddTransactionModal = ({ isOpen, onClose, onSuccess, activeWallet, editData }) => {
  const { isSignedIn } = useAuth();
  const navigate = useNavigate();
  const securedAxios = useAxios(); // For internal API calls

  const isEditingExisting = Boolean(editData && editData._id);

  const [type, setType] = useState('expense');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(() => toLocalDateInput());
  const [initialEditDate, setInitialEditDate] = useState('');
  const [category, setCategory] = useState('');

  const [deductFromWallet, setDeductFromWallet] = useState(false);
  const [imageFile, setImageFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [receiptRemoved, setReceiptRemoved] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // RESET LOGIC
  useEffect(() => {
    if (isOpen) {
      setImageFile(null);
      setReceiptRemoved(false);
      setError('');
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
  }, [isOpen, editData]);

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
        wallet: activeWallet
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
      const resolvedWallet = (editData && editData.wallet) ? editData.wallet : activeWallet;
      const targetWallet = resolvedWallet === 'home' ? 'personal' : resolvedWallet;

      let finalAmount = Math.round(Math.abs(parsedAmount) * 100) / 100;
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
            <h2 className="text-white font-bold">{isEditingExisting ? 'Edit Transaction' : 'New Transaction'}</h2>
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

          <form onSubmit={handleSubmit} className="p-4 md:p-6 space-y-4 md:space-y-6">
            {error && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs">
                {error}
              </div>
            )}

            <div className="space-y-2">
              <label className="text-xs font-medium text-slate-400 uppercase tracking-wider">Amount</label>
              <div className={`relative flex items-center p-4 rounded-xl border ${currentMode.bg} ${currentMode.border}`}>
                <span className={`text-2xl font-bold mr-2 ${currentMode.color}`}>$</span>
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

                {/* IMAGE UPLOAD BUTTON */}
                <div className="shrink-0 ml-2 relative">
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
                </div>
              </div>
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