import React, { useEffect } from 'react';
import ReactDOM from 'react-dom';
import { X } from 'lucide-react';

const ReceiptLightbox = ({ imageUrl, onClose, alt = 'Receipt' }) => {
  useEffect(() => {
    if (!imageUrl) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [imageUrl, onClose]);

  if (!imageUrl) return null;

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[99999] bg-black/95 backdrop-blur-xl flex items-center justify-center p-4 sm:p-8 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <button
        onClick={onClose}
        aria-label="Close receipt preview"
        className="absolute top-6 right-6 sm:top-8 sm:right-8 text-slate-400 hover:text-white transition-colors bg-white/10 p-3 rounded-full hover:bg-white/20 z-50"
      >
        <X size={24} />
      </button>

      <img
        src={imageUrl}
        alt={alt}
        className="max-w-full max-h-[85vh] rounded-lg shadow-2xl border border-white/10 object-contain"
        onClick={(e) => e.stopPropagation()}
      />
    </div>,
    document.body
  );
};

export default ReceiptLightbox;