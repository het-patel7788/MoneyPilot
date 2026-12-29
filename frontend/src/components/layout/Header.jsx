import React from 'react';
import { UserButton, useUser, SignedIn, SignedOut } from "@clerk/clerk-react";
import { Sparkles, Bell, Menu, X, ChevronDown } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useCurrency } from '../../context/CurrencyContext';

const Header = ({ toggleMobileMenu, isMobileMenuOpen }) => {
  const { user } = useUser();
  const navigate = useNavigate();
  const { currencyConfig, openCurrencyModal } = useCurrency();

  // Shared Button Style for Consistency
  const buttonStyle = "px-3 md:px-5 py-2 rounded-full border border-emerald-500/50 text-emerald-400 text-xs md:text-sm font-medium hover:bg-emerald-500 hover:text-slate-900 transition-all duration-300 shadow-[0_0_10px_rgba(16,185,129,0.1)] hover:shadow-[0_0_20px_rgba(16,185,129,0.4)]";

  return (
    // FIXED POSITION: Glued to top, full width, highest z-index
    <header className="fixed top-0 left-0 w-full z-50 bg-slate-900/90 backdrop-blur-md border-b border-white/5 px-2.5 sm:px-4 md:px-6 py-3 md:py-4 flex items-center justify-between gap-2">
      
      {/* 1. LEFT: Mobile Menu (Guests + Signed-In) & Logo */}
      <div className="flex items-center gap-1.5 sm:gap-2 md:gap-3 min-w-0">
        <button
          type="button"
          onClick={toggleMobileMenu}
          className="md:hidden relative p-1.5 text-slate-400 hover:text-emerald-400 transition-colors shrink-0"
          aria-label="Toggle menu"
        >
          {isMobileMenuOpen ? <X size={22} /> : <Menu size={22} />}
        </button>

        {/* Logo */}
        <div onClick={() => navigate('/')} className="flex items-center gap-1.5 sm:gap-2 cursor-pointer hover:opacity-80 transition-opacity min-w-0">
          <div className="p-1.5 md:p-2 rounded-lg bg-emerald-500/10 text-emerald-400 shadow-[0_0_15px_rgba(16,185,129,0.2)] shrink-0">
            <Sparkles size={15} className="md:w-[18px] md:h-[18px]" />
          </div>
          <span className="font-bold text-sm sm:text-base md:text-lg tracking-wide text-slate-100 truncate">
            MoneyPilot
          </span>
        </div>
      </div>

      {/* 2. MIDDLE: Spacer */}
      <div className="flex-1 min-w-0"></div>

      {/* 3. RIGHT: Actions */}
      <div className="flex items-center gap-2 sm:gap-3 md:gap-6 shrink-0">

        {/* --- LOGGED IN VIEW --- */}
        <SignedIn>
            {/* Notification Bell (Desktop) */}
            <button className="hidden md:flex relative p-2 text-slate-400 hover:text-emerald-400 transition-colors">
              <Bell size={20} />
              <span className="absolute top-2 right-2 w-2 h-2 bg-rose-500 rounded-full border border-slate-900"></span>
            </button>

            {/* Currency Switcher Pill */}
            <button
              type="button"
              onClick={openCurrencyModal}
              title={`Account currency: ${currencyConfig.name}`}
              className="group flex items-center gap-1 sm:gap-2 pl-1 pr-2 sm:pl-1.5 sm:pr-2.5 py-1 rounded-full bg-gradient-to-r from-emerald-500/10 via-slate-800/80 to-slate-800/80 hover:from-emerald-500/20 hover:to-slate-800 border border-emerald-500/25 hover:border-emerald-400/60 shadow-[0_0_12px_rgba(16,185,129,0.12)] hover:shadow-[0_0_18px_rgba(16,185,129,0.28)] transition-all duration-300 shrink-0 cursor-pointer"
            >
              <span className="min-w-[22px] h-5 sm:min-w-[24px] sm:h-6 px-1.5 rounded-full bg-emerald-500/20 ring-1 ring-emerald-400/30 text-emerald-300 font-mono font-bold text-[11px] sm:text-xs flex items-center justify-center group-hover:bg-emerald-500/30 group-hover:text-emerald-200 transition-colors">
                {currencyConfig.shortSymbol}
              </span>
              <span className="hidden sm:inline text-xs font-semibold tracking-wider text-slate-100 group-hover:text-white transition-colors">
                {currencyConfig.code}
              </span>
              <ChevronDown
                size={12}
                className="text-slate-400 group-hover:text-emerald-300 group-hover:translate-y-0.5 transition-all"
              />
            </button>

            {/* Divider - Hidden on mobile */}
            <div className="hidden md:block h-6 w-px bg-white/10"></div>

            {/* User Profile */}
            <div className="flex items-center gap-2 md:gap-3">
                <div className="hidden md:flex flex-col items-end justify-center">
                  <span className="text-sm font-medium text-slate-200">
                    {user?.firstName || "Pilot"}
                  </span>
                </div>
                <UserButton 
                  afterSignOutUrl="/" 
                  appearance={{
                    elements: {
                      avatarBox: "w-8 h-8 md:w-9 md:h-9 border-2 border-emerald-500/20 hover:border-emerald-500 transition-colors"
                    }
                  }} 
                />
            </div>
        </SignedIn>

        {/* --- GUEST VIEW (Both Buttons Same Style) --- */}
        <SignedOut>
            <div className="flex items-center gap-2 md:gap-4">
                {/* 1. Login */}
                <button 
                  onClick={() => navigate('/sign-in')}
                  className={buttonStyle}
                >
                  Login
                </button>

                {/* 2. Sign Up - Hidden text on very small screens */}
                <button 
                  onClick={() => navigate('/sign-up')}
                  className={buttonStyle}
                >
                  <span className="hidden xs:inline">Sign Up</span>
                  <span className="xs:hidden">Join</span>
                </button>
            </div>
        </SignedOut>

      </div>

    </header>
  );
};

export default Header;