import React, { useState, lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, useParams, Outlet, Navigate } from 'react-router-dom';
import { SignIn, SignUp } from '@clerk/clerk-react';
import { Loader } from 'lucide-react';

// Core layout & landing page (loaded immediately)
import Sidebar from "./components/layout/Sidebar";
import Header from "./components/layout/Header";
import Footer from "./components/layout/Footer";
import CurrencyModal from "./components/common/CurrencyModal";
import Dashboard from './pages/Dashboard';
import { WalletProvider, useWallets } from './context/WalletContext';
import { CurrencyProvider } from './context/CurrencyContext';

// Lazy-loaded pages & modals (split out of the initial JS bundle)
const InvestmentDetails = lazy(() => import('./pages/InvestmentDetails'));
const QuickGuideModal = lazy(() => import('./components/common/QuickGuideModal'));

const PageLoader = ({ label = 'Loading...' }) => (
  <div className="flex h-[calc(100vh-100px)] items-center justify-center w-full">
    <div className="flex flex-col items-center gap-4">
      <Loader className="animate-spin text-emerald-400" size={40} />
      <p className="text-slate-400 animate-pulse text-sm">{label}</p>
    </div>
  </div>
);

// --- 1. HELPER COMPONENTS ---

const WalletWrapper = () => {
  const { walletId } = useParams();
  const { wallets, walletsLoading } = useWallets();

  const normalized = (walletId || '').toLowerCase();

  if (normalized === 'home' || normalized === 'overview') {
    return <Navigate to="/" replace />;
  }

  if (walletsLoading) {
    return <PageLoader label="Loading Wallet..." />;
  }

  const matchedWallet = wallets.find((w) => w.id === normalized);
  if (!matchedWallet) {
    return <Navigate to="/" replace />;
  }

  return <Dashboard walletType={matchedWallet.id} walletLabel={matchedWallet.label} />;
};

const SignInPage = () => (
  <div className="flex justify-center items-center min-h-screen bg-[#0f172a]">
    <SignIn path="/sign-in" routing="path" signUpUrl="/sign-up" />
  </div>
);

const SignUpPage = () => (
  <div className="flex justify-center items-center min-h-screen bg-[#0f172a]">
    <SignUp path="/sign-up" routing="path" signInUrl="/sign-in" />
  </div>
);

// --- 2. THE LAYOUT (Using Outlet) ---
const Layout = () => {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isGuideOpen, setIsGuideOpen] = useState(false);

  const toggleMobileMenu = () => {
    setIsMobileMenuOpen(!isMobileMenuOpen);
  };

  const openGuide = () => {
    setIsGuideOpen(true);
  };

  return (
    <div className="min-h-screen bg-[#0f172a] text-white flex flex-col relative overflow-x-hidden">
      {/* HEADER */}
      <div className="relative z-50">
        <Header
          toggleMobileMenu={toggleMobileMenu}
          isMobileMenuOpen={isMobileMenuOpen}
          onOpenGuide={openGuide}
        />
      </div>

      {/* SIDEBAR - Mobile (Overlay) - Outside main container for proper z-index */}
      <Sidebar
        isMobile={true}
        isOpen={isMobileMenuOpen}
        onClose={() => setIsMobileMenuOpen(false)}
        onOpenGuide={openGuide}
      />

      <div className="flex flex-1 w-full min-w-0 pt-16 md:pt-20 pb-10 relative z-0">
        {/* SIDEBAR - Desktop */}
        <aside className="hidden md:block w-20 flex-none relative z-40">
          <div className="sticky top-28 h-fit">
            <Sidebar onOpenGuide={openGuide} />
          </div>
        </aside>

        {/* MAIN CONTENT */}
        <main className="flex-1 min-w-0 px-3 md:px-6 min-h-[calc(100vh-4rem)] md:min-h-[calc(100vh-5rem)] relative z-0 overflow-x-hidden">
          <Outlet context={{ onOpenGuide: openGuide }} />
        </main>
      </div>

      {/* FOOTER */}
      <div className="relative z-0 bg-[#0f172a] border-t border-white/5 mt-auto">
        <Footer />
      </div>

      {/* QUICK GUIDE MODAL (only downloads when opened) */}
      {isGuideOpen && (
        <Suspense fallback={null}>
          <QuickGuideModal isOpen={isGuideOpen} onClose={() => setIsGuideOpen(false)} />
        </Suspense>
      )}
    </div>
  );
};

// --- 3. MAIN APP ---
function App() {
  return (
    <Router>
      <WalletProvider>
        <CurrencyProvider>
          <Routes>
            {/* --- PUBLIC ROUTES (Login/Signup) --- */}
            <Route path="/sign-in/*" element={<SignInPage />} />
            <Route path="/sign-up/*" element={<SignUpPage />} />

            {/* --- MAIN APP ROUTES (Publicly Accessible) --- */}
            <Route element={<Layout />}>
              <Route path="/" element={<Dashboard walletType="home" />} />
              <Route path="/:walletId" element={<WalletWrapper />} />
              <Route
                path="/investment/:id"
                element={
                  <Suspense fallback={<PageLoader label="Loading Investment..." />}>
                    <InvestmentDetails />
                  </Suspense>
                }
              />
            </Route>

            {/* Fallback */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>

          {/* Mandatory first-time currency picker & account currency switcher */}
          <CurrencyModal />
        </CurrencyProvider>
      </WalletProvider>
    </Router>
  );
}

export default App;