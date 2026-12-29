import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '@clerk/clerk-react';
import axios from 'axios';
import {
  ArrowLeft,
  Calendar,
  FileText,
  DollarSign,
  Activity,
  X,
  TrendingUp,
  Wallet,
  History,
  Pencil,
  RotateCcw,
  Trash2,
  AlertTriangle,
  Loader,
  Paperclip,
  CheckCircle,
  ExternalLink
} from 'lucide-react';
import ReactDOM from 'react-dom';
import useAxios from '../api/axios';
import { formatDate, formatDateTime } from '../utils/formatDate';

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const roundMoney = (val) => Math.round((Number(val) || 0) * 100) / 100;

const toLocalDateInput = (dateValue) => {
  const d = dateValue ? new Date(dateValue) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getDescendants = (family, startNodeId) => {
  const childrenMap = new Map();
  family.forEach((doc) => {
    if (!doc.parentId) return;
    if (!childrenMap.has(doc.parentId)) {
      childrenMap.set(doc.parentId, []);
    }
    childrenMap.get(doc.parentId).push(doc);
  });

  const result = [];
  const queue = [startNodeId];
  const seen = new Set([startNodeId]);

  while (queue.length > 0) {
    const current = queue.shift();
    const children = childrenMap.get(current) || [];
    for (const child of children) {
      if (!seen.has(child._id)) {
        seen.add(child._id);
        result.push(child);
        queue.push(child._id);
      }
    }
  }
  return result;
};

const InvestmentDetails = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { isLoaded, isSignedIn } = useAuth();
  const securedAxios = useAxios();

  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [family, setFamily] = useState([]);
  const [rootTx, setRootTx] = useState(null);
  const [hasTransfer, setHasTransfer] = useState(false);
  const [previousHistory, setPreviousHistory] = useState([]);
  const [previousHistorySavedAt, setPreviousHistorySavedAt] = useState(null);
  const [viewMode, setViewMode] = useState('live'); // 'live' | 'previous'
  const [viewImage, setViewImage] = useState(null);

  // Action Modals State
  const [editRootOpen, setEditRootOpen] = useState(false);
  const [rootForm, setRootForm] = useState({
    text: '',
    amount: '',
    date: '',
    initialDate: '',
    deductFromWallet: false
  });
  const [rootImageFile, setRootImageFile] = useState(null);
  const [rootPreview, setRootPreview] = useState(null);
  const [rootReceiptRemoved, setRootReceiptRemoved] = useState(false);

  const [editingExit, setEditingExit] = useState(null);
  const [exitTotalInput, setExitTotalInput] = useState('');
  const [exitWithdrawAmount, setExitWithdrawAmount] = useState(0);

  const [undoTarget, setUndoTarget] = useState(null);
  const [deleteFamilyOpen, setDeleteFamilyOpen] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [modalError, setModalError] = useState('');

  const fetchDetails = useCallback(async () => {
    if (!isLoaded) return;

    if (!isSignedIn) {
      navigate('/sign-in', { replace: true });
      return;
    }

    setLoading(true);
    setNotFound(false);
    try {
      const res = await securedAxios.get(`/api/transaction/family/${id}`);
      const loadedFamily = res.data?.data || [];

      if (loadedFamily.length === 0) {
        setNotFound(true);
        setFamily([]);
        setRootTx(null);
        return;
      }

      const sortedAsc = [...loadedFamily].sort((a, b) => (a._id < b._id ? -1 : 1));
      const matchedRoot = res.data.root || sortedAsc.find((t) => !t.parentId) || sortedAsc[0];

      setFamily(loadedFamily);
      setRootTx(matchedRoot);
      setHasTransfer(Boolean(res.data.hasTransfer));
      setPreviousHistory(res.data.previousHistory || []);
      setPreviousHistorySavedAt(res.data.previousHistorySavedAt || null);
    } catch (err) {
      console.error('Error fetching investment details', err);
      if (err?.response?.status === 404 || err?.response?.status === 400) {
        setNotFound(true);
      }
    } finally {
      setLoading(false);
    }
  }, [id, isLoaded, isSignedIn, navigate, securedAxios]);

  useEffect(() => {
    fetchDetails();
  }, [fetchDetails]);

  // Close lightbox & modals on Escape
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key !== 'Escape' || submitting || uploading) return;
      if (viewImage) setViewImage(null);
      else if (editRootOpen) setEditRootOpen(false);
      else if (editingExit) setEditingExit(null);
      else if (undoTarget) setUndoTarget(null);
      else if (deleteFamilyOpen) setDeleteFamilyOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [viewImage, editRootOpen, editingExit, undoTarget, deleteFamilyOpen, submitting, uploading]);

  // Clean up blob preview URLs
  useEffect(() => {
    return () => {
      if (rootPreview && rootPreview.startsWith('blob:')) {
        URL.revokeObjectURL(rootPreview);
      }
    };
  }, [rootPreview]);

  // --- COMPUTED LIVE STATS & TIMELINE ---
  const { liveStats, liveTimeline, exitCount } = useMemo(() => {
    if (family.length === 0) {
      return {
        liveStats: { invested: 0, returned: 0, currentValue: 0, netResult: 0, isProfit: true },
        liveTimeline: [],
        exitCount: 0
      };
    }

    const invested = rootTx ? Math.abs(rootTx.amount) : 0;
    const exits = family.filter((t) => t.type === 'income' || t.category === 'Trade');
    const returned = roundMoney(exits.reduce((acc, t) => acc + Math.abs(t.amount), 0));
    const activeItem = family.find(
      (t) => t.status !== 'closed' && (t.type === 'investment' || t.category === 'Investment')
    );
    const currentVal = activeItem ? Math.abs(activeItem.amount) : 0;
    const net = roundMoney(returned + currentVal - invested);

    const timeline = family
      .filter((tx) => {
        const isRoot = !tx.parentId && tx.type === 'investment';
        const isExit = tx.type === 'income' || tx.category === 'Trade';
        const isActive = tx.status !== 'closed' && (tx.type === 'investment' || tx.category === 'Investment');
        return isRoot || isExit || isActive;
      })
      .sort((a, b) => (a._id > b._id ? -1 : a._id < b._id ? 1 : 0));

    return {
      liveStats: {
        invested,
        returned,
        currentValue: currentVal,
        netResult: net,
        isProfit: net >= 0
      },
      liveTimeline: timeline,
      exitCount: exits.length
    };
  }, [family, rootTx]);

  // --- COMPUTED PREVIOUS HISTORY STATS & TIMELINE ---
  const { prevStats, prevTimeline } = useMemo(() => {
    if (previousHistory.length === 0) {
      return {
        prevStats: { invested: 0, returned: 0, currentValue: 0, netResult: 0, isProfit: true },
        prevTimeline: []
      };
    }

    const rootEntry = previousHistory.find((e) => e.eventType === 'root');
    const invested = rootEntry ? Math.abs(rootEntry.amount) : 0;
    const returned = roundMoney(
      previousHistory
        .filter((e) => e.eventType === 'exit')
        .reduce((acc, e) => acc + Math.abs(e.amount), 0)
    );
    const activeEntry = previousHistory.find((e) => e.eventType === 'active');
    const currentVal = activeEntry ? Math.abs(activeEntry.amount) : 0;
    const net = roundMoney(returned + currentVal - invested);

    return {
      prevStats: {
        invested,
        returned,
        currentValue: currentVal,
        netResult: net,
        isProfit: net >= 0
      },
      prevTimeline: [...previousHistory].reverse()
    };
  }, [previousHistory]);

  const activeStats = viewMode === 'previous' ? prevStats : liveStats;

  const getWalletInvestmentsPath = () => {
    const w = (rootTx?.wallet || 'personal').toLowerCase();
    return w === 'personal' || w === 'home' ? '/?view=investments' : `/${w}?view=investments`;
  };

  const getWalletHistoryPath = () => {
    const w = (rootTx?.wallet || 'personal').toLowerCase();
    return w === 'personal' || w === 'home' ? '/?view=history' : `/${w}?view=history`;
  };

  // --- OPEN EDIT ROOT MODAL ---
  const openEditRootModal = () => {
    if (!rootTx) return;
    const dateStr = toLocalDateInput(rootTx.date || rootTx.createdAt);
    setRootForm({
      text: rootTx.text || '',
      amount: String(Math.abs(rootTx.amount)),
      date: dateStr,
      initialDate: dateStr,
      deductFromWallet: hasTransfer
    });
    setRootImageFile(null);
    setRootPreview(rootTx.imageUrl || null);
    setRootReceiptRemoved(false);
    setModalError('');
    setEditRootOpen(true);
  };

  const handleRootFileSelect = (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      setModalError('Only JPG, PNG, or WebP images are allowed.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setModalError('File is too large. Max size is 5MB.');
      return;
    }
    setModalError('');
    setRootImageFile(file);
    setRootReceiptRemoved(false);
    setRootPreview(URL.createObjectURL(file));
  };

  const uploadRootImage = async () => {
    if (!rootImageFile) return rootReceiptRemoved ? null : (rootTx?.imageUrl || null);
    setUploading(true);
    try {
      const sigRes = await securedAxios.get('/api/upload/signature');
      const { signature, timestamp, folder, allowedFormats, apiKey, cloudName } = sigRes.data;

      const formData = new FormData();
      formData.append('file', rootImageFile);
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

  const handleSaveRoot = async (e) => {
    e.preventDefault();
    if (!rootTx || submitting || uploading) return;

    const parsedAmount = parseFloat(rootForm.amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setModalError('Principal amount must be greater than 0.');
      return;
    }

    setSubmitting(true);
    setModalError('');
    try {
      let imageUrl = rootReceiptRemoved ? null : (rootTx.imageUrl || null);
      if (rootImageFile) {
        try {
          imageUrl = await uploadRootImage();
        } catch (uploadErr) {
          console.error('Receipt upload failed:', uploadErr);
          setModalError('Receipt upload failed. Please try again or remove the image.');
          return;
        }
      }

      const payload = {
        text: rootForm.text.trim() || rootTx.text,
        amount: roundMoney(parsedAmount),
        deductFromWallet: rootForm.deductFromWallet,
        imageUrl
      };

      if (rootForm.date && rootForm.date !== rootForm.initialDate) {
        payload.date = rootForm.date;
      }

      await securedAxios.put(`/api/transaction/investment/${rootTx._id}/root`, payload);
      setEditRootOpen(false);
      await fetchDetails();
    } catch (err) {
      console.error('Failed to update investment:', err);
      setModalError(err?.response?.data?.error || 'Could not update investment.');
    } finally {
      setSubmitting(false);
    }
  };

  // --- OPEN EDIT EXIT MODAL ---
  const openEditExitModal = (tx) => {
    const parentBucket = family.find((d) => d._id === tx.parentId);
    const siblingRollover = family.find((d) => d.type === 'investment' && d.parentId === tx.parentId);
    const newerDocs = siblingRollover ? getDescendants(family, siblingRollover._id) : [];

    const existingWithdraw = roundMoney(Math.abs(tx.amount));
    const existingTotal = parentBucket
      ? roundMoney(parentBucket.currentValue)
      : roundMoney(existingWithdraw + (siblingRollover ? Math.abs(siblingRollover.amount) : 0));

    setEditingExit({ tx, parentBucket, newerDocs });
    setExitTotalInput(String(existingTotal));
    setExitWithdrawAmount(existingWithdraw);
    setModalError('');
  };

  const parsedExitTotal = parseFloat(exitTotalInput);
  const validExitTotal =
    exitTotalInput !== '' && Number.isFinite(parsedExitTotal) && parsedExitTotal >= 0
      ? roundMoney(parsedExitTotal)
      : null;
  const exitRemaining =
    validExitTotal !== null ? roundMoney(Math.max(0, validExitTotal - exitWithdrawAmount)) : 0;
  const exitSliderPercent =
    validExitTotal && validExitTotal > 0 ? Math.min(100, (exitWithdrawAmount / validExitTotal) * 100) : 0;

  const handleSaveExit = async (e) => {
    e.preventDefault();
    if (!editingExit || submitting || validExitTotal === null) return;

    const isWriteOff = validExitTotal === 0 && exitWithdrawAmount === 0;
    if (!isWriteOff && exitWithdrawAmount <= 0) {
      setModalError('Withdraw amount must be greater than 0 unless writing off at $0.');
      return;
    }

    setSubmitting(true);
    setModalError('');
    try {
      await securedAxios.put(`/api/transaction/investment/${editingExit.tx._id}/exit`, {
        totalValue: validExitTotal,
        withdrawAmount: exitWithdrawAmount
      });
      setEditingExit(null);
      await fetchDetails();
    } catch (err) {
      console.error('Failed to edit exit:', err);
      setModalError(err?.response?.data?.error || 'Could not update exit event.');
    } finally {
      setSubmitting(false);
    }
  };

  // --- OPEN UNDO EXIT MODAL ---
  const openUndoModal = (tx) => {
    const siblingRollover = family.find((d) => d.type === 'investment' && d.parentId === tx.parentId);
    const newerDocs = siblingRollover ? getDescendants(family, siblingRollover._id) : [];
    setUndoTarget({ tx, newerDocs });
    setModalError('');
  };

  const handleConfirmUndo = async () => {
    if (!undoTarget || submitting) return;
    setSubmitting(true);
    setModalError('');
    try {
      await securedAxios.post(`/api/transaction/investment/${undoTarget.tx._id}/undo`);
      setUndoTarget(null);
      await fetchDetails();
    } catch (err) {
      console.error('Failed to undo exit:', err);
      setModalError(err?.response?.data?.error || 'Could not undo exit.');
    } finally {
      setSubmitting(false);
    }
  };

  // --- DELETE ENTIRE INVESTMENT FAMILY ---
  const handleDeleteFamily = async () => {
    if (!rootTx || submitting) return;
    setSubmitting(true);
    setModalError('');
    try {
      await securedAxios.delete(`/api/transaction/investment/${rootTx._id}/family`);
      setDeleteFamilyOpen(false);
      navigate(getWalletHistoryPath(), { replace: true });
    } catch (err) {
      console.error('Failed to delete investment family:', err);
      setModalError(err?.response?.data?.error || 'Could not delete investment.');
    } finally {
      setSubmitting(false);
    }
  };

  // Live check whether Edit Root will trigger a rollback
  const rootEditWillRollback =
    exitCount > 0 &&
    rootTx &&
    (Math.abs((parseFloat(rootForm.amount) || 0) - Math.abs(rootTx.amount)) > 0.001 ||
      (rootForm.date && rootForm.date !== rootForm.initialDate));

  if (!isLoaded || loading) {
    return (
      <div className="min-h-screen bg-[#020617] flex items-center justify-center">
        <div className="text-white animate-pulse">Loading Ledger...</div>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="min-h-screen bg-[#020617] text-white p-4 md:p-8 flex flex-col items-center justify-center text-center">
        <h2 className="text-2xl font-bold mb-2">Investment Not Found</h2>
        <p className="text-slate-400 text-sm mb-6">This investment record does not exist or you do not have access to it.</p>
        <button
          onClick={() => navigate('/')}
          className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm transition-colors"
        >
          <ArrowLeft size={16} /> Back to Dashboard
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#020617] text-white p-4 md:p-8 animate-fade-in pb-20 relative">

      {/* HEADER */}
      <div className="max-w-4xl mx-auto mb-8">
        <button
          onClick={() => navigate(-1)}
          className="flex items-center gap-2 text-slate-400 hover:text-white transition-colors mb-6 group text-sm md:text-base"
        >
          <ArrowLeft size={18} className="group-hover:-translate-x-1 transition-transform" /> Back to Dashboard
        </button>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start md:items-center gap-3 md:gap-4 min-w-0">
            <div className="p-3 md:p-4 bg-indigo-500/10 rounded-2xl border border-indigo-500/20 text-indigo-400 shrink-0 mt-1 md:mt-0">
              <Activity size={28} className="md:w-8 md:h-8" />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl md:text-3xl font-bold truncate">
                {rootTx?.text || 'Investment Ledger'}
              </h1>
              <p className="text-slate-500 text-xs md:text-sm mt-1 flex flex-wrap items-center gap-1.5">
                <span>Tracking ID:</span>
                <span className="font-mono text-slate-400 bg-white/5 px-2 py-0.5 rounded truncate max-w-full block sm:inline">
                  {rootTx?._id || id}
                </span>
              </p>
            </div>
          </div>

          {/* HEADER ACTIONS: TWO-HISTORY SWITCHER & DELETE */}
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {previousHistory.length > 0 && (
              viewMode === 'live' ? (
                <button
                  onClick={() => setViewMode('previous')}
                  className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 text-xs font-bold uppercase tracking-wider transition-all"
                >
                  <History size={15} /> Previous History
                </button>
              ) : (
                <button
                  onClick={() => setViewMode('live')}
                  className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold uppercase tracking-wider transition-all shadow-lg shadow-indigo-500/20"
                >
                  <ArrowLeft size={15} /> Back to Live Ledger
                </button>
              )
            )}

            {viewMode === 'live' && rootTx && (
              <button
                onClick={() => { setModalError(''); setDeleteFamilyOpen(true); }}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-400 text-xs font-bold uppercase tracking-wider transition-all"
                title="Delete entire investment"
              >
                <Trash2 size={14} /> <span className="hidden sm:inline">Delete</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* READ-ONLY PREVIOUS HISTORY BANNER */}
      {viewMode === 'previous' && (
        <div className="max-w-4xl mx-auto mb-6 p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <History size={20} className="text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-amber-300">
                Previous History (Read-Only Backup)
              </p>
              <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                Saved {previousHistorySavedAt ? formatDateTime(previousHistorySavedAt) : 'before your last rollback'}.
                Use this as a reference while re-entering updated steps. The next time you roll back an older step, this backup will be replaced by your current live history.
              </p>
            </div>
          </div>
          <button
            onClick={() => setViewMode('live')}
            className="shrink-0 px-4 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 text-xs font-bold uppercase tracking-wider transition-all"
          >
            Back to Live
          </button>
        </div>
      )}

      {/* STATS GRID */}
      <div className="max-w-4xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-4 mb-10 md:mb-12">

        {/* BOX 1: ORIGINAL PRINCIPAL */}
        <div className="bg-slate-900/50 p-5 md:p-6 rounded-2xl border border-white/5 relative overflow-hidden group hover:border-indigo-500/20 transition-colors flex flex-col justify-center">
          <p className="text-slate-400 text-[10px] md:text-xs font-bold uppercase tracking-widest relative z-10">
            {viewMode === 'previous' ? 'Previous Original Principal' : 'Original Principal'}
          </p>
          <p className="text-3xl md:text-4xl font-bold text-white mt-1 md:mt-2 relative z-10">
            ${activeStats.invested.toLocaleString()}
          </p>
          <div className="absolute -right-4 -bottom-4 md:-right-6 md:-bottom-6 text-slate-800 opacity-20 group-hover:opacity-30 transition-opacity">
            <DollarSign size={80} className="md:w-[100px] md:h-[100px]" />
          </div>
        </div>

        {/* BOX 2: CURRENT STATUS */}
        <div className={`bg-slate-900/50 p-5 md:p-6 rounded-2xl border relative overflow-hidden group transition-colors flex flex-col justify-center ${activeStats.isProfit ? 'border-emerald-500/20 hover:border-emerald-500/40' : 'border-rose-500/20 hover:border-rose-500/40'}`}>

          <div className="flex justify-between items-start mb-4 md:mb-6">
            <p className="text-slate-400 text-[10px] md:text-xs font-bold uppercase tracking-widest mt-1">
              {viewMode === 'previous' ? 'Status Before Rollback' : 'Current Status'}
            </p>
            <div className={`px-2.5 py-1 rounded-lg text-[10px] md:text-xs font-bold border ${activeStats.isProfit ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400' : 'bg-rose-500/10 border-rose-500/20 text-rose-400'}`}>
              Net: {activeStats.isProfit ? '+' : ''}${activeStats.netResult.toLocaleString()}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-4 sm:gap-0">
            <div className="sm:pr-6 border-b sm:border-b-0 sm:border-r border-white/10 pb-4 sm:pb-0">
              <p className="text-[10px] text-slate-500 uppercase tracking-wider mb-1">Cash Out</p>
              <p className="text-xl md:text-2xl font-bold text-emerald-400 flex items-center gap-1.5">
                <TrendingUp size={16} className="md:w-[18px] md:h-[18px]" /> ${activeStats.returned.toLocaleString()}
              </p>
            </div>

            <div className="sm:pl-6">
              <p className="text-[10px] text-slate-500 uppercase tracking-wider mb-1">Active Assets</p>
              <p className="text-xl md:text-2xl font-bold text-blue-400 flex items-center gap-1.5">
                <Wallet size={16} className="md:w-[18px] md:h-[18px]" /> ${activeStats.currentValue.toLocaleString()}
              </p>
            </div>
          </div>

        </div>
      </div>

      {/* THE TIMELINE */}
      <div className="max-w-3xl mx-auto">
        <h3 className="text-lg md:text-xl font-bold mb-6 md:mb-8 border-b border-white/10 pb-4 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <Calendar size={18} className="text-indigo-400 md:w-5 md:h-5" />
            {viewMode === 'previous' ? 'Previous Lifecycle Events (Read-Only)' : 'Lifecycle Events'}
          </span>
        </h3>

        {viewMode === 'previous' ? (
          /* --- READ-ONLY PREVIOUS HISTORY TIMELINE --- */
          <div className="space-y-0 relative border-l-2 border-amber-500/30 ml-3 md:ml-6 pb-10">
            {prevTimeline.map((evt, idx) => {
              const isRoot = evt.eventType === 'root';
              const isExit = evt.eventType === 'exit';
              const isActive = evt.eventType === 'active';
              const isEventLoss = evt.exitOutcome === 'loss' || (evt.text && evt.text.includes('Strategy Loss'));

              let borderColor = 'border-slate-800 bg-slate-900/40';
              let dotColor = 'bg-slate-600';
              let title = 'EVENT';
              let amountColor = 'text-slate-300';

              if (isActive) {
                borderColor = 'border-blue-500/30 bg-blue-500/5';
                dotColor = 'bg-blue-500';
                title = 'ACTIVE HOLDING (BEFORE ROLLBACK)';
                amountColor = 'text-blue-400';
              } else if (isExit) {
                if (!isEventLoss) {
                  borderColor = 'border-emerald-500/30 bg-emerald-500/5';
                  dotColor = 'bg-emerald-500';
                  title = 'STRATEGY YIELD (PROFIT)';
                  amountColor = 'text-emerald-400';
                } else {
                  borderColor = 'border-rose-500/30 bg-rose-500/5';
                  dotColor = 'bg-rose-500';
                  title = 'STRATEGY EXIT (LOSS)';
                  amountColor = 'text-rose-400';
                }
              } else if (isRoot) {
                borderColor = 'border-indigo-500/30 bg-indigo-500/5';
                dotColor = 'bg-indigo-500';
                title = 'INITIAL ENTRY (PRINCIPAL)';
                amountColor = 'text-indigo-200';
              }

              return (
                <div key={`${evt.eventType}-${idx}`} className="relative pl-6 md:pl-12 py-4 first:pt-0">
                  <div className={`absolute -left-[9px] top-6 md:top-8 w-4 h-4 rounded-full border-4 border-[#020617] ${dotColor} z-10`} />
                  <div className={`p-4 md:p-5 rounded-xl border ${borderColor}`}>
                    <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-2 sm:gap-4">
                      <div className="min-w-0">
                        <p className="text-[9px] md:text-[10px] font-bold uppercase tracking-widest mb-1.5 text-amber-300/80">
                          {title}
                        </p>
                        <h4 className="text-white font-medium text-base md:text-lg leading-tight break-words">{evt.text}</h4>
                        <div className="flex items-center gap-3 mt-2 text-[10px] md:text-xs text-slate-400 font-mono">
                          <span>{formatDate(evt.date)}</span>
                        </div>
                      </div>
                      <div className="text-left sm:text-right shrink-0 mt-2 sm:mt-0 pt-3 sm:pt-0 border-t border-white/5 sm:border-0">
                        <p className={`text-lg md:text-xl font-mono font-bold ${amountColor}`}>
                          {isExit ? '+' : ''}${Math.abs(evt.amount).toLocaleString()}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* --- LIVE INTERACTIVE TIMELINE --- */
          <div className="space-y-0 relative border-l-2 border-slate-800 ml-3 md:ml-6 pb-10">
            {liveTimeline.map((tx) => {
              const isExit = tx.type === 'income' || tx.category === 'Trade';
              const isRoot = !tx.parentId && tx.type === 'investment';
              const isActive = tx.status !== 'closed' && (tx.type === 'investment' || tx.category === 'Investment');
              const isEventLoss = tx.exitOutcome === 'loss' || (tx.text && tx.text.includes('Strategy Loss'));

              let borderColor = 'border-slate-800';
              let dotColor = 'bg-slate-800';
              let title = 'EVENT';
              let amountColor = 'text-slate-500';
              let labelColor = 'text-slate-500';

              if (isRoot && isActive) {
                borderColor = 'border-indigo-500/40 bg-indigo-500/10';
                dotColor = 'bg-blue-500 animate-pulse shadow-[0_0_15px_#3b82f6]';
                title = 'INITIAL ENTRY • ACTIVE HOLDING';
                amountColor = 'text-blue-300';
                labelColor = 'text-indigo-300';
              } else if (isActive) {
                borderColor = 'border-blue-500/30 bg-blue-500/5';
                dotColor = 'bg-blue-500 animate-pulse';
                title = 'CURRENTLY ACTIVE HOLDING';
                amountColor = 'text-blue-400';
                labelColor = 'text-blue-400';
              } else if (isExit) {
                if (!isEventLoss) {
                  borderColor = 'border-emerald-500/30 bg-emerald-500/5';
                  dotColor = 'bg-emerald-500 shadow-[0_0_15px_#10b981]';
                  title = 'STRATEGY YIELD (PROFIT)';
                  amountColor = 'text-emerald-400';
                  labelColor = 'text-emerald-400';
                } else {
                  borderColor = 'border-rose-500/30 bg-rose-500/5';
                  dotColor = 'bg-rose-500 shadow-[0_0_15px_#f43f5e]';
                  title = 'STRATEGY EXIT (LOSS)';
                  amountColor = 'text-rose-400';
                  labelColor = 'text-rose-400';
                }
              } else if (isRoot) {
                borderColor = 'border-indigo-500/30 bg-indigo-500/5';
                dotColor = 'bg-indigo-500 shadow-[0_0_15px_#6366f1]';
                title = 'INITIAL ENTRY (PRINCIPAL)';
                amountColor = 'text-indigo-200';
                labelColor = 'text-indigo-400';
              }

              return (
                <div key={tx._id} className="relative pl-6 md:pl-12 py-4 first:pt-0">
                  <div className={`absolute -left-[9px] top-6 md:top-8 w-4 h-4 rounded-full border-4 border-[#020617] ${dotColor} z-10 transition-all`} />

                  <div className={`p-4 md:p-5 rounded-xl border ${borderColor} transition-all`}>
                    <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-2 sm:gap-4">
                      <div className="min-w-0">
                        <p className={`text-[9px] md:text-[10px] font-bold uppercase tracking-widest mb-1 md:mb-1.5 ${labelColor}`}>
                          {title}
                        </p>
                        <h4 className="text-white font-medium text-base md:text-lg leading-tight break-words">{tx.text}</h4>
                        <div className="flex flex-wrap items-center gap-3 mt-1.5 md:mt-2 text-[10px] md:text-xs text-slate-400 font-mono">
                          <span>{formatDate(tx.date || tx.createdAt)}</span>
                          {isRoot && (
                            <span className="px-2 py-0.5 rounded bg-white/5 text-slate-300 font-sans text-[10px]">
                              {hasTransfer ? 'Inside Money' : 'Outside Money'}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="text-left sm:text-right shrink-0 mt-2 sm:mt-0 pt-3 sm:pt-0 border-t border-white/5 sm:border-0">
                        <p className={`text-lg md:text-xl font-mono font-bold ${amountColor}`}>
                          {isExit ? '+' : ''}${Math.abs(tx.amount).toLocaleString()}
                        </p>
                      </div>
                    </div>

                    {/* ACTION ROW */}
                    <div className="mt-4 pt-3.5 border-t border-white/5 flex flex-wrap items-center gap-2">
                      {isRoot && (
                        <button
                          onClick={openEditRootModal}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-indigo-500/20 border border-white/10 hover:border-indigo-500/40 text-xs text-slate-200 hover:text-indigo-200 font-semibold transition-all"
                        >
                          <Pencil size={13} /> Edit Entry
                        </button>
                      )}

                      {isExit && (
                        <>
                          <button
                            onClick={() => openEditExitModal(tx)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-indigo-500/20 border border-white/10 hover:border-indigo-500/40 text-xs text-slate-200 hover:text-indigo-200 font-semibold transition-all"
                          >
                            <Pencil size={13} /> Edit Exit
                          </button>
                          <button
                            onClick={() => openUndoModal(tx)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-xs text-rose-300 font-semibold transition-all"
                          >
                            <RotateCcw size={13} /> Undo Exit
                          </button>
                        </>
                      )}

                      {isActive && (
                        <button
                          onClick={() => navigate(getWalletInvestmentsPath())}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/30 text-xs text-blue-300 font-semibold transition-all"
                        >
                          <ExternalLink size={13} /> Exit / Withdraw
                        </button>
                      )}

                      {tx.imageUrl && (
                        <button
                          onClick={() => setViewImage(tx.imageUrl)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#020617] border border-white/10 hover:border-emerald-500/50 hover:bg-emerald-500/10 hover:text-emerald-300 transition-all text-xs text-slate-300 font-semibold"
                        >
                          <FileText size={13} /> View Receipt
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ========================================== */}
      {/* MODAL 1: EDIT INITIAL ENTRY (ROOT)         */}
      {/* ========================================== */}
      {editRootOpen && ReactDOM.createPortal(
        <div
          className="fixed inset-0 z-[99999] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !submitting && !uploading && setEditRootOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#0f172a] border border-white/10 rounded-2xl shadow-2xl overflow-hidden relative"
          >
            <button
              onClick={() => setEditRootOpen(false)}
              disabled={submitting || uploading}
              className="absolute top-4 right-4 text-slate-400 hover:text-white disabled:opacity-50"
            >
              <X size={20} />
            </button>

            <div className="p-5 border-b border-white/5">
              <h2 className="text-lg font-bold text-white">Edit Initial Investment</h2>
              <p className="text-xs text-slate-400 mt-0.5">Update name, principal, date, funding source, or receipt.</p>
            </div>

            <form onSubmit={handleSaveRoot} className="p-5 space-y-4">
              {modalError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs">
                  {modalError}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs text-slate-400 uppercase font-bold tracking-wider">Investment Name</label>
                <input
                  type="text"
                  value={rootForm.text}
                  onChange={(e) => setRootForm({ ...rootForm, text: e.target.value })}
                  className="w-full p-3 rounded-xl bg-white/5 border border-white/10 text-sm text-white outline-none focus:border-indigo-500/50"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs text-slate-400 uppercase font-bold tracking-wider">Principal ($)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={rootForm.amount}
                    onChange={(e) => setRootForm({ ...rootForm, amount: e.target.value })}
                    className="w-full p-3 rounded-xl bg-white/5 border border-white/10 text-sm text-white font-mono outline-none focus:border-indigo-500/50"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs text-slate-400 uppercase font-bold tracking-wider">Date</label>
                  <input
                    type="date"
                    value={rootForm.date}
                    onChange={(e) => setRootForm({ ...rootForm, date: e.target.value })}
                    className="w-full p-3 rounded-xl bg-white/5 border border-white/10 text-sm text-white outline-none [color-scheme:dark] focus:border-indigo-500/50"
                  />
                </div>
              </div>

              {/* Inside / Outside Money Toggle */}
              <div
                onClick={() => setRootForm({ ...rootForm, deductFromWallet: !rootForm.deductFromWallet })}
                className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer transition-all ${rootForm.deductFromWallet ? 'bg-indigo-500/20 border-indigo-500/50' : 'bg-slate-800/50 border-white/5'}`}
              >
                <div>
                  <p className={`text-sm font-bold ${rootForm.deductFromWallet ? 'text-indigo-300' : 'text-slate-300'}`}>
                    {rootForm.deductFromWallet ? 'Using Inside Money' : 'Using Outside Money'}
                  </p>
                  <p className="text-[10px] text-slate-500">
                    {rootForm.deductFromWallet ? 'Deducts from Cash Available' : 'External cash / pocket'}
                  </p>
                </div>
                <div className={`w-10 h-5 rounded-full relative transition-colors ${rootForm.deductFromWallet ? 'bg-indigo-500' : 'bg-slate-700'}`}>
                  <div className={`absolute top-1 left-1 w-3 h-3 bg-white rounded-full transition-transform ${rootForm.deductFromWallet ? 'translate-x-5' : 'translate-x-0'}`} />
                </div>
              </div>

              {/* Receipt Upload / Replace / Remove */}
              <div className="flex items-center justify-between p-3 rounded-xl bg-white/5 border border-white/10">
                <span className="text-xs text-slate-400 font-medium">Receipt Image</span>
                <div className="flex items-center gap-2">
                  <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 transition-colors">
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleRootFileSelect} />
                    {rootPreview ? <CheckCircle size={14} className="text-emerald-400" /> : <Paperclip size={14} />}
                    {rootPreview ? 'Replace' : 'Attach'}
                  </label>
                  {rootPreview && (
                    <button
                      type="button"
                      onClick={() => { setRootImageFile(null); setRootPreview(null); setRootReceiptRemoved(true); }}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs transition-colors"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>

              {/* Rollback Warning if Principal or Date changed on an investment with exits */}
              {rootEditWillRollback ? (
                <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2.5">
                  <AlertTriangle size={18} className="text-amber-400 shrink-0 mt-0.5" />
                  <p className="text-xs text-amber-200 leading-relaxed">
                    <strong>Rollback Warning:</strong> Changing Principal or Date will delete all <strong>{exitCount}</strong> exit(s) above this entry, reverse <strong>${liveStats.returned.toLocaleString()}</strong> from Cash Available, and save your current timeline to <strong>Previous History</strong> (replacing any older backup).
                  </p>
                </div>
              ) : exitCount > 0 ? (
                <p className="text-[11px] text-emerald-400/80">
                  Safe update — changing name, funding source, or receipt keeps all exit history intact.
                </p>
              ) : null}

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  disabled={submitting || uploading}
                  onClick={() => setEditRootOpen(false)}
                  className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || uploading}
                  className={`flex-1 py-2.5 rounded-xl font-bold text-sm text-white flex items-center justify-center gap-2 ${rootEditWillRollback ? 'bg-amber-600 hover:bg-amber-500' : 'bg-indigo-600 hover:bg-indigo-500'} disabled:opacity-50`}
                >
                  {(submitting || uploading) && <Loader size={15} className="animate-spin" />}
                  {uploading ? 'Uploading...' : submitting ? 'Saving...' : rootEditWillRollback ? 'Rollback & Save' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ========================================== */}
      {/* MODAL 2: EDIT EXIT EVENT                   */}
      {/* ========================================== */}
      {editingExit && ReactDOM.createPortal(
        <div
          className="fixed inset-0 z-[99999] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !submitting && setEditingExit(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#0f172a] border border-white/10 rounded-2xl shadow-2xl overflow-hidden relative"
          >
            <button
              onClick={() => setEditingExit(null)}
              disabled={submitting}
              className="absolute top-4 right-4 text-slate-400 hover:text-white disabled:opacity-50"
            >
              <X size={20} />
            </button>

            <div className="p-5 border-b border-white/5">
              <h2 className="text-lg font-bold text-white">Edit Exit Event</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Position Principal: <span className="font-mono text-white font-bold">${Math.abs(editingExit.parentBucket?.amount || 0).toLocaleString()}</span>
              </p>
            </div>

            <form onSubmit={handleSaveExit} className="p-5 space-y-4">
              {modalError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs">
                  {modalError}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs text-indigo-400 uppercase font-bold tracking-wider">Total Value at Exit ($)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={exitTotalInput}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val !== '' && parseFloat(val) < 0) return;
                    setExitTotalInput(val);
                    const num = parseFloat(val);
                    if (Number.isFinite(num) && num >= 0 && exitWithdrawAmount > num) {
                      setExitWithdrawAmount(roundMoney(num));
                    }
                    setModalError('');
                  }}
                  className="w-full p-3 rounded-xl bg-slate-900 border border-indigo-500/30 text-white font-mono text-base font-bold outline-none focus:border-indigo-400"
                  required
                />
              </div>

              {validExitTotal !== null && validExitTotal > 0 ? (
                <>
                  <div className="px-1">
                    <input
                      type="range"
                      min="0"
                      max="100"
                      step="0.1"
                      value={exitSliderPercent}
                      onChange={(e) => {
                        const pct = parseFloat(e.target.value);
                        setExitWithdrawAmount(roundMoney(validExitTotal * (pct / 100)));
                        setModalError('');
                      }}
                      className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3">
                      <label className="text-[10px] text-emerald-400 font-bold uppercase tracking-widest block mb-1">
                        Cash Out ($)
                      </label>
                      <input
                        type="number"
                        min="0"
                        max={validExitTotal}
                        step="0.01"
                        value={exitWithdrawAmount > 0 ? exitWithdrawAmount : ''}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === '') { setExitWithdrawAmount(0); return; }
                          let num = parseFloat(raw);
                          if (!Number.isFinite(num) || num < 0) num = 0;
                          if (num > validExitTotal) num = validExitTotal;
                          setExitWithdrawAmount(roundMoney(num));
                          setModalError('');
                        }}
                        placeholder="0"
                        className="w-full bg-transparent text-white font-mono font-bold text-base outline-none"
                      />
                    </div>

                    <div className="bg-slate-800/50 border border-white/5 rounded-xl p-3">
                      <label className="text-[10px] text-slate-400 font-bold uppercase tracking-widest block mb-1">
                        Auto Active ($)
                      </label>
                      <div className="text-blue-300 font-mono font-bold text-base">
                        ${exitRemaining.toLocaleString()}
                      </div>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-400 text-center">
                    {exitRemaining > 0
                      ? `Active holding automatically adjusts to $${exitRemaining.toLocaleString()}.`
                      : `Full Exit — position will be marked Closed with $${exitWithdrawAmount.toLocaleString()} cashed out.`}
                  </p>
                </>
              ) : validExitTotal === 0 ? (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                  <strong>100% Write-Off:</strong> Closes this position with $0 cash returned and $0 active assets.
                </div>
              ) : null}

              {/* Older Exit Rollback Warning */}
              {editingExit.newerDocs.length > 0 && (() => {
                const newerExits = editingExit.newerDocs.filter((d) => d.category === 'Trade' || d.type === 'income');
                const newerCash = roundMoney(newerExits.reduce((sum, d) => sum + Math.abs(d.amount), 0));
                return (
                  <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2.5">
                    <AlertTriangle size={18} className="text-amber-400 shrink-0 mt-0.5" />
                    <p className="text-xs text-amber-200 leading-relaxed">
                      <strong>Older Step Rollback:</strong> Saving this will delete <strong>{newerExits.length}</strong> newer exit(s) above it and reverse <strong>${newerCash.toLocaleString()}</strong> from Cash Available. Your full current timeline will be saved to <strong>Previous History</strong> (replacing any older backup).
                    </p>
                  </div>
                );
              })()}

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setEditingExit(null)}
                  className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || validExitTotal === null || (validExitTotal > 0 && exitWithdrawAmount <= 0)}
                  className={`flex-1 py-2.5 rounded-xl font-bold text-sm text-white flex items-center justify-center gap-2 ${editingExit.newerDocs.length > 0 ? 'bg-amber-600 hover:bg-amber-500' : 'bg-emerald-600 hover:bg-emerald-500'} disabled:opacity-50`}
                >
                  {submitting && <Loader size={15} className="animate-spin" />}
                  {submitting ? 'Saving...' : editingExit.newerDocs.length > 0 ? 'Rollback & Update' : 'Save Exit'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ========================================== */}
      {/* MODAL 3: UNDO EXIT CONFIRMATION            */}
      {/* ========================================== */}
      {undoTarget && ReactDOM.createPortal(
        <div
          className="fixed inset-0 z-[99999] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !submitting && setUndoTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-[#0f172a] border border-white/10 rounded-2xl shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-amber-500/15 text-amber-400 shrink-0">
                <RotateCcw size={20} />
              </div>
              <div>
                <h3 className="text-base font-bold text-white">Undo This Exit?</h3>
                {(() => {
                  const newerExits = undoTarget.newerDocs.filter((d) => d.category === 'Trade' || d.type === 'income');
                  const totalCashReversal = roundMoney(
                    Math.abs(undoTarget.tx.amount) +
                    newerExits.reduce((sum, d) => sum + Math.abs(d.amount), 0)
                  );
                  return (
                    <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
                      This will reopen the previous holding as Active, reverse <strong>${totalCashReversal.toLocaleString()}</strong> from Cash Available
                      {newerExits.length > 0 ? `, and delete ${newerExits.length} newer exit(s) above it` : ''}.
                      Your full current timeline will be saved to <strong>Previous History</strong> (replacing any older backup).
                    </p>
                  );
                })()}
              </div>
            </div>

            {modalError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs">
                {modalError}
              </div>
            )}

            <div className="flex gap-3 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setUndoTarget(null)}
                className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleConfirmUndo}
                className="flex-1 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {submitting && <Loader size={15} className="animate-spin" />}
                {submitting ? 'Undoing...' : 'Confirm Undo'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ========================================== */}
      {/* MODAL 4: DELETE ENTIRE INVESTMENT FAMILY   */}
      {/* ========================================== */}
      {deleteFamilyOpen && ReactDOM.createPortal(
        <div
          className="fixed inset-0 z-[99999] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !submitting && setDeleteFamilyOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-[#0f172a] border border-rose-500/30 rounded-2xl shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-rose-500/15 text-rose-400 shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h3 className="text-base font-bold text-white">Delete Entire Investment?</h3>
                <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
                  This permanently deletes <strong>{rootTx?.text}</strong>, its entire lifecycle history ({exitCount} exit(s)), and any attached receipt.
                  {hasTransfer && (
                    <> Your <strong>${liveStats.invested.toLocaleString()}</strong> Inside-Money transfer will be restored to Cash Available.</>
                  )}
                  {liveStats.returned > 0 && (
                    <> Recorded payouts of <strong>${liveStats.returned.toLocaleString()}</strong> will be removed from Cash Available.</>
                  )}
                </p>
              </div>
            </div>

            {modalError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs">
                {modalError}
              </div>
            )}

            <div className="flex gap-3 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setDeleteFamilyOpen(false)}
                className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleDeleteFamily}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {submitting && <Loader size={15} className="animate-spin" />}
                {submitting ? 'Deleting...' : 'Delete Forever'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* IMAGE POPUP MODAL (PORTAL) */}
      {viewImage && ReactDOM.createPortal(
        <div
          className="fixed inset-0 z-[99999] bg-black/95 backdrop-blur-xl flex items-center justify-center p-4 md:p-8 animate-in fade-in duration-200"
          onClick={() => setViewImage(null)}
        >
          <button
            onClick={() => setViewImage(null)}
            className="absolute top-6 right-6 md:top-8 md:right-8 text-slate-400 hover:text-white transition-colors bg-white/10 p-3 rounded-full hover:bg-white/20 z-50"
          >
            <X size={24} />
          </button>

          <img
            src={viewImage}
            alt="Receipt"
            className="max-w-full max-h-[85vh] rounded-lg shadow-2xl border border-white/10 object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>,
        document.body
      )}

    </div>
  );
};

export default InvestmentDetails;