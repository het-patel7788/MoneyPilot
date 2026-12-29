import React, { useState, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  ArrowDownLeft,
  Trash2,
  Pencil,
  RefreshCw,
  Zap,
  MoreVertical,
  FileText,
  X,
  Lock,
  TrendingUp,
  TrendingDown,
  PieChart,
  ExternalLink,
  AlertTriangle,
  Loader
} from 'lucide-react';
import { formatDate } from '../../utils/formatDate';

const TransactionList = ({ transactions, onDelete, onEdit }) => {
  const navigate = useNavigate();

  // Allow regular cash transactions + collapsed investment summary rows
  const displayTransactions = transactions
    .filter((tx) => tx.isInvestmentSummary || tx.type !== 'investment')
    .sort((a, b) => {
      const dateA = new Date(a.date);
      const dateB = new Date(b.date);

      if (dateA < dateB) return 1;
      if (dateA > dateB) return -1;

      const timeA = new Date(a.createdAt || a.date);
      const timeB = new Date(b.createdAt || b.date);
      return timeB - timeA;
    });

  const [openMenuId, setOpenMenuId] = useState(null);
  const [menuPosition, setMenuPosition] = useState({ top: 0, left: 0 });
  const menuRef = useRef(null);
  const [viewImageUrl, setViewImageUrl] = useState(null);
  const [expandedId, setExpandedId] = useState(null);
  const [confirmDeleteTx, setConfirmDeleteTx] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setOpenMenuId(null);
      }
    };
    const handleScroll = () => setOpenMenuId(null);
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setOpenMenuId(null);
        setViewImageUrl(null);
        if (!deleting) setConfirmDeleteTx(null);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [deleting]);

  const handleMenuClick = (e, txId) => {
    e.stopPropagation();
    if (openMenuId === txId) {
      setOpenMenuId(null);
    } else {
      const rect = e.currentTarget.getBoundingClientRect();
      const menuHeight = 140;
      const openUpward = rect.bottom + menuHeight > window.innerHeight;
      setMenuPosition({
        top: openUpward ? Math.max(8, rect.top - menuHeight) : rect.bottom + 5,
        left: Math.max(8, rect.right - 192)
      });
      setOpenMenuId(txId);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteTx || deleting) return;
    setDeleting(true);
    try {
      await onDelete(confirmDeleteTx._id);
      setConfirmDeleteTx(null);
    } catch {
      setConfirmDeleteTx(null);
    } finally {
      setDeleting(false);
    }
  };

  const activeTx = displayTransactions.find((t) => t._id === openMenuId);
  const isActiveTxProtected =
    activeTx && !activeTx.isInvestmentSummary && (activeTx.category === 'Transfer' || activeTx.category === 'Trade');

  return (
    <>
      <div className="flex flex-col gap-3 w-full relative">
        {displayTransactions.length === 0 ? (
          <div className="text-center p-8 rounded-xl border border-white/5 border-dashed">
            <p className="text-slate-500 text-sm">No recent activity.</p>
          </div>
        ) : (
          displayTransactions.map((tx) => {
            // --- COLLAPSED INVESTMENT SUMMARY ROW ---
            if (tx.isInvestmentSummary) {
              const isProfit = tx.netPnL > 0;
              const isLoss = tx.netPnL < 0;
              const isFreshDeployed = tx.netPnL === 0 && tx.exitCount === 0;

              let cardClass = 'bg-gradient-to-r from-indigo-950/60 to-slate-900/60 border-indigo-500/25 hover:border-indigo-400/50';
              let iconBoxClass = 'bg-indigo-500/15 text-indigo-400';
              let amountClass = 'text-indigo-300 font-bold';
              let headlineAmount = `$${tx.invested.toLocaleString()}`;
              let amountSubLabel = isFreshDeployed ? 'DEPLOYED' : 'BREAK-EVEN';

              if (isProfit) {
                cardClass = 'bg-gradient-to-r from-emerald-900/35 to-indigo-900/35 border-emerald-500/25 hover:border-emerald-400/50';
                iconBoxClass = 'bg-emerald-500/15 text-emerald-400';
                amountClass = 'text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 to-indigo-400 font-bold';
                headlineAmount = `+$${tx.netPnL.toLocaleString()}`;
                amountSubLabel = 'NET PROFIT';
              } else if (isLoss) {
                cardClass = 'bg-gradient-to-r from-rose-900/30 to-purple-900/30 border-rose-500/25 hover:border-rose-400/50';
                iconBoxClass = 'bg-rose-500/15 text-rose-400';
                amountClass = 'text-transparent bg-clip-text bg-gradient-to-r from-rose-400 to-purple-400 font-bold';
                headlineAmount = `-$${Math.abs(tx.netPnL).toLocaleString()}`;
                amountSubLabel = 'NET LOSS';
              } else if (!isFreshDeployed) {
                headlineAmount = '$0';
              }

              return (
                <div
                  key={tx._id}
                  onClick={() => navigate(`/investment/${tx.rootId}`)}
                  className={`group flex flex-col p-3 rounded-xl border transition-all relative cursor-pointer ${cardClass}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      <div className={`p-2 rounded-full shrink-0 ${iconBoxClass}`}>
                        {isProfit ? <TrendingUp size={16} /> : isLoss ? <TrendingDown size={16} /> : <PieChart size={16} />}
                      </div>

                      <div className="flex-1 min-w-0 pr-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <p className="font-semibold text-sm text-white truncate leading-tight">
                            {tx.text}
                          </p>
                          <span
                            className={`shrink-0 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${
                              tx.isClosed
                                ? 'bg-slate-800/80 text-slate-400 border-white/10'
                                : 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30'
                            }`}
                          >
                            {tx.isClosed ? 'Closed' : 'Active'}
                          </span>
                        </div>

                        <p className="text-[11px] text-slate-400 truncate mt-1 font-mono">
                          In ${tx.invested.toLocaleString()}
                          {tx.returned > 0 ? ` • Out $${tx.returned.toLocaleString()}` : ''}
                          {tx.activeVal > 0 ? ` • Active $${tx.activeVal.toLocaleString()}` : ''}
                        </p>

                        <div className="flex items-center gap-2 mt-1">
                          <p className="text-[10px] text-slate-500">
                            {formatDate(tx.date || tx.createdAt)}
                          </p>
                          {tx.imageUrl && (
                            <span className="flex items-center gap-1 text-[9px] text-emerald-400 font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border border-emerald-500/20 bg-emerald-500/5">
                              <FileText size={8} /> Receipt
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 pl-1">
                      <div className="text-right">
                        <span className={`block font-mono text-sm whitespace-nowrap ${amountClass}`}>
                          {headlineAmount}
                        </span>
                        <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-500">
                          {amountSubLabel}
                        </span>
                      </div>

                      <button
                        onClick={(e) => handleMenuClick(e, tx._id)}
                        className={`p-2 rounded-lg transition-colors ${openMenuId === tx._id ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-white hover:bg-white/5'}`}
                      >
                        <MoreVertical size={16} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            }

            // --- REGULAR INCOME / EXPENSE ROW ---
            const isTransfer = tx.category === 'Transfer';
            const isTrade = tx.category === 'Trade';
            const isPositive = tx.amount >= 0;
            const isLoss = tx.exitOutcome === 'loss' || (tx.text && tx.text.includes('Strategy Loss'));
            const domId = isTransfer ? `tx-${tx.rootId || tx.parentId || tx._id}` : undefined;
            const isExpanded = expandedId === tx._id;

            let bgClass = 'bg-slate-800/40 border-white/5 hover:border-white/10';
            if (isTransfer) bgClass = 'bg-slate-800/20 border-white/5 opacity-75 transition-colors duration-500';
            if (isTrade) {
              bgClass = isLoss
                ? 'bg-gradient-to-r from-rose-900/30 to-purple-900/30 border-rose-500/20'
                : 'bg-gradient-to-r from-emerald-900/40 to-indigo-900/40 border-indigo-500/30';
            }

            let iconClass = isPositive ? 'bg-emerald-500/10 text-emerald-400' : 'bg-red-500/10 text-red-400';
            if (isTransfer) iconClass = 'bg-slate-700/30 text-slate-500';
            if (isTrade) {
              iconClass = isLoss ? 'bg-rose-500/15 text-rose-400' : 'bg-indigo-500/20 text-indigo-400';
            }

            let textClass = isPositive ? 'text-emerald-400' : 'text-red-400';
            if (isTransfer) textClass = 'text-slate-500';
            if (isTrade) {
              textClass = isLoss
                ? 'text-transparent bg-clip-text bg-gradient-to-r from-rose-400 to-purple-400 font-bold'
                : 'text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 to-indigo-400 font-bold';
            }

            const amountPrefix = tx.amount < 0 ? '-' : (isPositive && !isLoss ? '+' : '');

            return (
              <div
                key={tx._id}
                id={domId}
                onClick={() => setExpandedId(isExpanded ? null : tx._id)}
                className={`group flex flex-col p-3 rounded-xl border transition-all relative cursor-pointer ${bgClass}`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <div className={`p-2 rounded-full shrink-0 ${iconClass}`}>
                      {isTransfer ? <RefreshCw size={16} /> :
                        isTrade ? <Zap size={16} fill="currentColor" /> :
                          (isPositive ? <ArrowUpRight size={16} /> : <ArrowDownLeft size={16} />)}
                    </div>

                    <div className="flex-1 min-w-0 pr-2">
                      <p className={`font-medium text-sm truncate leading-tight ${isTransfer ? 'text-slate-400' : 'text-slate-200'}`}>
                        {tx.text}
                      </p>

                      <div className="flex items-center gap-2 mt-1">
                        <p className="text-[10px] text-slate-500">
                          {formatDate(tx.date || tx.createdAt)}
                        </p>

                        {tx.imageUrl && !isExpanded && (
                          <span className="flex items-center gap-1 text-[9px] text-emerald-400 font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border border-emerald-500/20 bg-emerald-500/5">
                            <FileText size={8} /> Receipt
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 pl-2">
                    <span className={`block font-mono font-bold text-sm whitespace-nowrap ${textClass}`}>
                      {amountPrefix}${Math.abs(tx.amount).toLocaleString()}
                    </span>

                    <button
                      onClick={(e) => handleMenuClick(e, tx._id)}
                      className={`p-2 rounded-lg transition-colors ${openMenuId === tx._id ? 'bg-white/10 text-white' : 'text-slate-500 hover:text-white hover:bg-white/5'}`}
                    >
                      <MoreVertical size={16} />
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="mt-3 pt-3 border-t border-white/5 animate-in slide-in-from-top-2 duration-200">
                    <div className="bg-black/20 p-3 rounded-lg border border-white/5">
                      <p className={`text-xs whitespace-pre-wrap leading-relaxed ${isTransfer ? 'text-slate-400' : 'text-slate-300'}`}>
                        {tx.text}
                      </p>

                      {tx.imageUrl && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setViewImageUrl(tx.imageUrl);
                          }}
                          className="mt-3 flex items-center gap-1.5 text-[10px] text-emerald-400 font-bold uppercase tracking-wider px-2 py-1.5 rounded-lg border border-emerald-500/20 bg-emerald-500/5 hover:bg-emerald-500/20 transition-colors w-max"
                        >
                          <FileText size={12} /> View Attached Receipt
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* 3-DOT ACTION MENU */}
      {openMenuId && activeTx && ReactDOM.createPortal(
        <div
          ref={menuRef}
          style={{ top: menuPosition.top, left: menuPosition.left }}
          className="fixed z-[9999] w-48 bg-[#0f172a] border border-white/10 rounded-xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-100"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="p-1 space-y-1">
            {activeTx.isInvestmentSummary ? (
              <>
                <button
                  onClick={() => {
                    navigate(`/investment/${activeTx.rootId}`);
                    setOpenMenuId(null);
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2 text-sm text-indigo-300 hover:bg-indigo-500/15 rounded-lg transition-colors"
                >
                  <ExternalLink size={16} /> Manage Investment
                </button>
                {activeTx.imageUrl && (
                  <button
                    onClick={() => {
                      setViewImageUrl(activeTx.imageUrl);
                      setOpenMenuId(null);
                    }}
                    className="w-full flex items-center gap-3 px-3 py-2 text-sm text-emerald-400 hover:bg-emerald-500/10 rounded-lg transition-colors"
                  >
                    <FileText size={16} /> View Receipt
                  </button>
                )}
              </>
            ) : (
              <>
                {activeTx.imageUrl && (
                  <button
                    onClick={() => { setViewImageUrl(activeTx.imageUrl); setOpenMenuId(null); }}
                    className="w-full flex items-center gap-3 px-3 py-2 text-sm text-emerald-400 hover:bg-emerald-500/10 rounded-lg transition-colors"
                  >
                    <FileText size={16} /> View Receipt
                  </button>
                )}

                {isActiveTxProtected ? (
                  <div className="flex items-center gap-2 px-3 py-2 text-xs text-slate-500">
                    <Lock size={14} className="shrink-0" />
                    <span>Linked investment entry</span>
                  </div>
                ) : (
                  <>
                    <button
                      onClick={() => { onEdit(activeTx); setOpenMenuId(null); }}
                      className="w-full flex items-center gap-3 px-3 py-2 text-sm text-slate-300 hover:bg-white/5 rounded-lg transition-colors"
                    >
                      <Pencil size={16} /> Edit
                    </button>

                    <button
                      onClick={() => { setConfirmDeleteTx(activeTx); setOpenMenuId(null); }}
                      className="w-full flex items-center gap-3 px-3 py-2 text-sm text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors"
                    >
                      <Trash2 size={16} /> Delete
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </div>,
        document.body
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {confirmDeleteTx && ReactDOM.createPortal(
        <div
          className="fixed inset-0 z-[99999] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={() => !deleting && setConfirmDeleteTx(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-[#0f172a] border border-rose-500/30 rounded-2xl shadow-2xl p-6 space-y-4 animate-in zoom-in-95 duration-150"
          >
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-rose-500/15 text-rose-400 shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-bold text-white">Delete Transaction?</h3>
                <p className="text-xs text-slate-300 mt-1.5 leading-relaxed break-words">
                  Permanently delete <strong>{confirmDeleteTx.text}</strong> (
                  <span className="font-mono">
                    {confirmDeleteTx.amount < 0 ? '-' : '+'}${Math.abs(confirmDeleteTx.amount).toLocaleString()}
                  </span>
                  )?
                  {confirmDeleteTx.imageUrl && ' Its attached receipt will also be permanently removed.'}
                </p>
              </div>
            </div>

            <div className="flex gap-3 pt-1">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDeleteTx(null)}
                className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-sm transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                {deleting && <Loader size={15} className="animate-spin" />}
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* RECEIPT LIGHTBOX */}
      {viewImageUrl && ReactDOM.createPortal(
        <div
          className="fixed inset-0 z-[99999] bg-black/95 backdrop-blur-xl flex items-center justify-center p-8 animate-in fade-in duration-200"
          onClick={() => setViewImageUrl(null)}
        >
          <button
            onClick={() => setViewImageUrl(null)}
            className="absolute top-8 right-8 text-slate-400 hover:text-white transition-colors bg-white/10 p-3 rounded-full hover:bg-white/20 z-50"
          >
            <X size={24} />
          </button>

          <img
            src={viewImageUrl}
            alt="Receipt"
            className="max-w-full max-h-full rounded-lg shadow-2xl border border-white/10 object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>,
        document.body
      )}
    </>
  );
};

export default TransactionList;