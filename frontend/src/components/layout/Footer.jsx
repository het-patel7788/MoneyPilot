import React from 'react';
import { Github, Linkedin, Instagram, Wallet, FileText, PieChart, Sparkles } from 'lucide-react';

// Paste your profile URLs here (leave instagram empty to keep it display-only)
const SOCIAL_LINKS = {
  github: 'https://github.com/het-patel7788',
  linkedin: 'https://www.linkedin.com/in/gecgce2024het',
  instagram: ''
};

const Footer = () => {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="mt-auto border-t border-white/5 bg-slate-900 w-full relative z-10 overflow-hidden">
      {/* Subtle emerald top accent line */}
      <div className="h-px w-full bg-gradient-to-r from-transparent via-emerald-500/35 to-transparent" />

      <div className="max-w-7xl mx-auto px-5 sm:px-6 md:px-10 pt-10 md:pt-12 pb-8">

        {/* TOP SECTION */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-8 mb-10 pb-10 border-b border-white/5">

          {/* Brand */}
          <div className="sm:col-span-2 lg:col-span-1 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2.5 text-lg font-bold text-slate-200 mb-4">
                <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  <Sparkles size={15} />
                </div>
                <span className="text-emerald-400 tracking-wider">MONEYPILOT</span>
                <span className="text-[10px] px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-300 border border-emerald-500/20 font-mono">
                  v1.0
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-400 leading-relaxed max-w-sm">
                The personal wealth command center built for tracking multi-wallet cash flow, investments, and receipts in one place.
              </p>
            </div>
          </div>

          {/* Feature 1 */}
          <div className="p-4 rounded-2xl bg-slate-800/40 border border-white/5 hover:border-blue-500/25 transition-colors flex flex-col gap-2.5">
            <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-100">
              <div className="p-1.5 rounded-lg bg-blue-500/10 text-blue-400 border border-blue-500/20">
                <Wallet size={15} />
              </div>
              <span>Multi-Wallet</span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Isolate Personal, Business, Travel, and custom wallets with live side-by-side analytics.
            </p>
          </div>

          {/* Feature 2 */}
          <div className="p-4 rounded-2xl bg-slate-800/40 border border-white/5 hover:border-purple-500/25 transition-colors flex flex-col gap-2.5">
            <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-100">
              <div className="p-1.5 rounded-lg bg-purple-500/10 text-purple-400 border border-purple-500/20">
                <FileText size={15} />
              </div>
              <span>Evidence Locker</span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Attach and preview verified receipt images directly inside your transaction ledger.
            </p>
          </div>

          {/* Feature 3 */}
          <div className="p-4 rounded-2xl bg-slate-800/40 border border-white/5 hover:border-emerald-500/25 transition-colors flex flex-col gap-2.5">
            <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-100">
              <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                <PieChart size={15} />
              </div>
              <span>Asset Intelligence</span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Track active investments, partial exits, rollback backups, and real-time profit/loss.
            </p>
          </div>
        </div>

        {/* BOTTOM SECTION */}
        <div className="flex flex-col md:flex-row items-center justify-between gap-5">
          <div className="flex flex-wrap items-center justify-center md:justify-start gap-x-3 gap-y-1.5 text-[11px] text-slate-500 font-mono uppercase tracking-wider text-center">
            <span>© {currentYear} MoneyPilot Systems</span>
            <span className="hidden sm:inline text-slate-700">|</span>
            <span className="text-emerald-400/80">v1.0.0 (Beta Build)</span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-6">
            <div className="inline-flex items-center gap-2 bg-emerald-950/30 px-3 py-1.5 rounded-full border border-emerald-500/15 whitespace-nowrap shrink-0">
              <div className="relative flex h-2 w-2 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </div>
              <span className="text-[10px] font-semibold text-emerald-400 tracking-wider">
                SYSTEMS ONLINE
              </span>
            </div>

            <div className="flex items-center gap-2">
              <SocialLink href={SOCIAL_LINKS.github} label="GitHub">
                <Github size={16} />
              </SocialLink>
              <SocialLink href={SOCIAL_LINKS.linkedin} label="LinkedIn">
                <Linkedin size={16} />
              </SocialLink>
              <SocialLink href={SOCIAL_LINKS.instagram} label="Instagram">
                <Instagram size={16} />
              </SocialLink>
            </div>
          </div>
        </div>

      </div>
    </footer>
  );
};

const SocialLink = ({ href, label, children }) => {
  const baseClass =
    'p-2 rounded-lg bg-white/[0.03] hover:bg-white/10 border border-white/5 hover:border-white/15 text-slate-400 hover:text-white transition-all duration-200';

  if (!href) {
    return (
      <span
        role="img"
        aria-label={label}
        title={label}
        className={`${baseClass} cursor-default`}
      >
        {children}
      </span>
    );
  }

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      title={label}
      className={baseClass}
    >
      {children}
    </a>
  );
};

export default Footer;