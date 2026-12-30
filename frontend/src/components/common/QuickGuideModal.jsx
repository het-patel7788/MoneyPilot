import React, { useEffect } from 'react';
import ReactDOM from 'react-dom';
import {
  X,
  BookOpen,
  Wallet,
  PiggyBank,
  SlidersHorizontal,
  Download,
  Smartphone
} from 'lucide-react';

const GUIDE_SECTIONS = [
  {
    icon: Wallet,
    iconStyle: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
    title: 'Home vs. Wallets',
    points: [
      'Home combines your Total Net Worth and live In-vs-Out / Compare charts across every wallet.',
      'Quick Add on Home saves to Personal by default—change the top wallet dropdown anytime to log into Business, Travel, or custom wallets.'
    ]
  },
  {
    icon: PiggyBank,
    iconStyle: 'bg-purple-500/15 text-purple-400 border-purple-500/25',
    title: 'Inside vs. Outside Money',
    points: [
      'Inside Money deducts the invested amount from that wallet’s Cash Available and moves it into Invested Assets.',
      'Outside Money tracks external capital (cash in hand or another bank) without changing your wallet cash balance.'
    ]
  },
  {
    icon: SlidersHorizontal,
    iconStyle: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/25',
    title: 'Partial Exits & Safe Undo',
    points: [
      'Open any investment card to record partial exits, book profits, or recover principal using the strategy slider.',
      'If you undo or edit an older step, MoneyPilot automatically snapshots the earlier timeline under Previous History so nothing is lost.'
    ]
  },
  {
    icon: Download,
    iconStyle: 'bg-amber-500/15 text-amber-400 border-amber-500/25',
    title: 'Receipts, Currency & .txt Backups',
    points: [
      'Attach JPG, PNG, or WebP receipts directly inside Add Transaction (sign-in required) and tap any row to preview them.',
      'Account currency locks once records exist; download a clean .txt statement anytime from Home, History, or the Currency menu.'
    ]
  }
];

const QuickGuideModal = ({ isOpen, onClose }) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[99999] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-guide-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[88vh] bg-[#0f172a] border-t sm:border border-white/10 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* HEADER */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/25 shrink-0">
              <BookOpen size={18} />
            </div>
            <div className="min-w-0">
              <h2 id="quick-guide-title" className="text-base sm:text-lg font-bold text-white leading-tight">
                MoneyPilot Quick Guide
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Everything you need to navigate wallets, investments, and backups.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close guide"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-colors shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* BODY */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {GUIDE_SECTIONS.map((section) => {
              const IconComp = section.icon;
              return (
                <div
                  key={section.title}
                  className="p-4 rounded-xl bg-slate-900/70 border border-white/5 flex flex-col gap-2.5"
                >
                  <div className="flex items-center gap-2.5">
                    <div className={`p-1.5 rounded-lg border shrink-0 ${section.iconStyle}`}>
                      <IconComp size={15} />
                    </div>
                    <h3 className="text-sm font-bold text-slate-100">
                      {section.title}
                    </h3>
                  </div>

                  <ul className="space-y-1.5 text-xs text-slate-300 leading-relaxed list-disc pl-4 marker:text-slate-600">
                    {section.points.map((point, idx) => (
                      <li key={idx}>{point}</li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>

          {/* MOBILE NAVIGATION TIP */}
          <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-start gap-3">
            <div className="p-1.5 rounded-lg bg-emerald-500/15 text-emerald-400 shrink-0 mt-0.5">
              <Smartphone size={14} />
            </div>
            <p className="text-xs text-slate-200 leading-relaxed">
              <span className="font-bold text-emerald-300">Mobile Tip:</span> Inside any wallet, use the top pill tabs to jump between{' '}
              <span className="text-white font-semibold">Dashboard</span>,{' '}
              <span className="text-white font-semibold">History</span>, and{' '}
              <span className="text-white font-semibold">Investments</span> in one tap without opening the menu.
            </p>
          </div>
        </div>

        {/* FOOTER */}
        <div className="px-5 py-3.5 border-t border-white/10 bg-slate-900/60 flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-slate-500">
            Reopen anytime from the Sidebar or Header.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs sm:text-sm transition-colors"
          >
            Got it
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default QuickGuideModal;