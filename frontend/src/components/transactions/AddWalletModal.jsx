import React, { useState, useEffect } from 'react';
import ReactDOM from 'react-dom';
import { X, Wallet, Trash2, Loader, AlertTriangle } from 'lucide-react';
import { motion } from 'framer-motion';

const AddWalletModal = ({ isOpen, onClose, onAdd, onEdit, onDelete, editData }) => {
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  // 1. PRE-FILL DATA IF EDITING
  useEffect(() => {
    if (isOpen) {
      if (editData) {
        setName(editData.label);
      } else {
        setName('');
      }
      setError('');
      setLoading(false);
      setConfirmDelete(false);
    }
  }, [isOpen, editData]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim() || loading) return;

    setLoading(true);
    setError('');
    try {
      if (editData) {
        await onEdit(editData.id, name.trim());
      } else {
        await onAdd(name.trim());
      }
      onClose();
    } catch (err) {
      setError(err?.response?.data?.error || 'Could not save wallet. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    if (loading || !editData) return;

    setLoading(true);
    setError('');
    try {
      await onDelete(editData.id);
      onClose();
    } catch (err) {
      setError(err?.response?.data?.error || 'Could not delete wallet. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onClick={() => !loading && onClose()}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm bg-[#0f172a] border border-white/10 rounded-2xl shadow-2xl overflow-hidden relative"
      >
        <button
          onClick={onClose}
          disabled={loading}
          className="absolute top-4 right-4 text-slate-400 hover:text-white transition-colors disabled:opacity-50"
        >
          <X size={20} />
        </button>

        <div className="p-6 text-center border-b border-white/5">
          <div className="w-12 h-12 rounded-full bg-blue-500/20 text-blue-400 flex items-center justify-center mx-auto mb-3">
            <Wallet size={24} />
          </div>
          <h2 className="text-xl font-bold text-white">
            {editData ? 'Manage Wallet' : 'Create New Wallet'}
          </h2>
          <p className="text-sm text-slate-400 mt-1">
            {editData ? 'Rename or remove this dashboard.' : 'Give your new dashboard a name.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs">
              {error}
            </div>
          )}

          {confirmDelete && editData ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-left flex items-start gap-3">
                <AlertTriangle size={20} className="text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-bold text-rose-300">Delete "{editData.label}"?</p>
                  <p className="text-xs text-slate-400 mt-1">
                    This permanently deletes this wallet and all transactions inside it. This action cannot be undone.
                  </p>
                </div>
              </div>

              <div className="flex gap-3">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => setConfirmDelete(false)}
                  className="flex-1 py-3 rounded-xl font-bold text-slate-300 bg-slate-800 hover:bg-slate-700 transition-all disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleDelete}
                  className="flex-1 py-3 rounded-xl font-bold text-white bg-rose-600 hover:bg-rose-500 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {loading && <Loader size={16} className="animate-spin" />}
                  {loading ? 'Deleting...' : 'Confirm Delete'}
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <label className="text-xs font-medium text-slate-400 uppercase tracking-wider">Wallet Name</label>
                <input
                  type="text"
                  autoFocus
                  maxLength={40}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={loading}
                  placeholder="e.g., Crypto, Side Hustle"
                  className="w-full p-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder-slate-500 focus:border-blue-500/50 focus:bg-blue-500/5 outline-none transition-all disabled:opacity-50"
                />
              </div>

              <div className="flex gap-3 pt-2">
                {/* SAVE BUTTON */}
                <button
                  type="submit"
                  disabled={!name.trim() || loading}
                  className="flex-1 py-3 rounded-xl font-bold text-white bg-blue-600 hover:bg-blue-500 transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-blue-500/20 flex items-center justify-center gap-2"
                >
                  {loading && <Loader size={16} className="animate-spin" />}
                  {loading ? 'Saving...' : (editData ? 'Save Changes' : 'Create Wallet')}
                </button>

                {/* DELETE BUTTON (Only in Edit Mode) */}
                {editData && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => setConfirmDelete(true)}
                    className="p-3 rounded-xl text-red-400 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 transition-all disabled:opacity-50"
                    title="Delete Wallet"
                  >
                    <Trash2 size={20} />
                  </button>
                )}
              </div>
            </>
          )}
        </form>
      </motion.div>
    </div>,
    document.body
  );
};

export default AddWalletModal;