import React from 'react';
import ReactDOM from 'react-dom';
import { X, AlertTriangle, Loader, Paperclip, CheckCircle, RotateCcw } from 'lucide-react';
import { roundMoney } from '../../utils/ledgerHelpers';
import { useCurrency } from '../../context/CurrencyContext';

export const EditRootModal = ({
  isOpen,
  onClose,
  onSubmit,
  rootForm,
  setRootForm,
  rootPreview,
  onFileSelect,
  onRemoveReceipt,
  rootEditWillRollback,
  exitCount,
  liveStats,
  modalError,
  submitting,
  uploading
}) => {
  const { currencyConfig, formatMoney } = useCurrency();

  if (!isOpen) return null;

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[99999] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => !submitting && !uploading && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-[#0f172a] border border-white/10 rounded-2xl shadow-2xl overflow-hidden relative"
      >
        <button
          onClick={onClose}
          disabled={submitting || uploading}
          className="absolute top-4 right-4 text-slate-400 hover:text-white disabled:opacity-50"
        >
          <X size={20} />
        </button>

        <div className="p-5 border-b border-white/5">
          <h2 className="text-lg font-bold text-white">Edit Initial Investment</h2>
          <p className="text-xs text-slate-400 mt-0.5">Update name, principal, date, funding source, or receipt.</p>
        </div>

        <form onSubmit={onSubmit} className="p-5 space-y-4">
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
              <label className="text-xs text-slate-400 uppercase font-bold tracking-wider">
                Principal ({currencyConfig.shortSymbol})
              </label>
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
                <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={onFileSelect} />
                {rootPreview ? <CheckCircle size={14} className="text-emerald-400" /> : <Paperclip size={14} />}
                {rootPreview ? 'Replace' : 'Attach'}
              </label>
              {rootPreview && (
                <button
                  type="button"
                  onClick={onRemoveReceipt}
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
                <strong>Rollback Warning:</strong> Changing Principal or Date will delete all <strong>{exitCount}</strong> exit(s) above this entry, reverse <strong>{formatMoney(liveStats.returned)}</strong> from Cash Available, and save your current timeline to <strong>Previous History</strong> (replacing any older backup).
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
              onClick={onClose}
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
  );
};

export const EditExitModal = ({
  editingExit,
  onClose,
  onSubmit,
  exitTotalInput,
  setExitTotalInput,
  exitWithdrawAmount,
  setExitWithdrawAmount,
  validExitTotal,
  exitRemaining,
  exitSliderPercent,
  modalError,
  setModalError,
  submitting
}) => {
  const { currencyConfig, formatMoney } = useCurrency();

  if (!editingExit) return null;

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[99999] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => !submitting && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-[#0f172a] border border-white/10 rounded-2xl shadow-2xl overflow-hidden relative"
      >
        <button
          onClick={onClose}
          disabled={submitting}
          className="absolute top-4 right-4 text-slate-400 hover:text-white disabled:opacity-50"
        >
          <X size={20} />
        </button>

        <div className="p-5 border-b border-white/5">
          <h2 className="text-lg font-bold text-white">Edit Exit Event</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Position Principal: <span className="font-mono text-white font-bold">{formatMoney(Math.abs(editingExit.parentBucket?.amount || 0))}</span>
          </p>
        </div>

        <form onSubmit={onSubmit} className="p-5 space-y-4">
          {modalError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs">
              {modalError}
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs text-indigo-400 uppercase font-bold tracking-wider">
              Total Value at Exit ({currencyConfig.shortSymbol})
            </label>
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
                    Cash Out ({currencyConfig.shortSymbol})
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
                    Auto Active ({currencyConfig.shortSymbol})
                  </label>
                  <div className="text-blue-300 font-mono font-bold text-base">
                    {formatMoney(exitRemaining)}
                  </div>
                </div>
              </div>

              <p className="text-[11px] text-slate-400 text-center">
                {exitRemaining > 0
                  ? `Active holding automatically adjusts to ${formatMoney(exitRemaining)}.`
                  : `Full Exit — position will be marked Closed with ${formatMoney(exitWithdrawAmount)} cashed out.`}
              </p>
            </>
          ) : validExitTotal === 0 ? (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              <strong>100% Write-Off:</strong> Closes this position with {formatMoney(0)} cash returned and {formatMoney(0)} active assets.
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
                  <strong>Older Step Rollback:</strong> Saving this will delete <strong>{newerExits.length}</strong> newer exit(s) above it and reverse <strong>{formatMoney(newerCash)}</strong> from Cash Available. Your full current timeline will be saved to <strong>Previous History</strong> (replacing any older backup).
                </p>
              </div>
            );
          })()}

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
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
  );
};

export const UndoExitModal = ({ undoTarget, onClose, onConfirm, modalError, submitting }) => {
  const { formatMoney } = useCurrency();

  if (!undoTarget) return null;

  const newerExits = undoTarget.newerDocs.filter((d) => d.category === 'Trade' || d.type === 'income');
  const totalCashReversal = roundMoney(
    Math.abs(undoTarget.tx.amount) +
    newerExits.reduce((sum, d) => sum + Math.abs(d.amount), 0)
  );

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[99999] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => !submitting && onClose()}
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
            <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
              This will reopen the previous holding as Active, reverse <strong>{formatMoney(totalCashReversal)}</strong> from Cash Available
              {newerExits.length > 0 ? `, and delete ${newerExits.length} newer exit(s) above it` : ''}.
              Your full current timeline will be saved to <strong>Previous History</strong> (replacing any older backup).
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
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-sm"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={onConfirm}
            className="flex-1 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {submitting && <Loader size={15} className="animate-spin" />}
            {submitting ? 'Undoing...' : 'Confirm Undo'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

export const DeleteFamilyModal = ({
  isOpen,
  onClose,
  onConfirm,
  rootTx,
  exitCount,
  hasTransfer,
  liveStats,
  modalError,
  submitting
}) => {
  const { formatMoney } = useCurrency();

  if (!isOpen) return null;

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[99999] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => !submitting && onClose()}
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
                <> Your <strong>{formatMoney(liveStats.invested)}</strong> Inside-Money transfer will be restored to Cash Available.</>
              )}
              {liveStats.returned > 0 && (
                <> Recorded payouts of <strong>{formatMoney(liveStats.returned)}</strong> will be removed from Cash Available.</>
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
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-sm"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={onConfirm}
            className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {submitting && <Loader size={15} className="animate-spin" />}
            {submitting ? 'Deleting...' : 'Delete Forever'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};