'use client';

import { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import Header from '@/components/Header';
import Sidebar from '@/components/Sidebar';

export default function AuthenticatedShell({
  companyName = '',
  companyLogo = '',
  userName = '',
  userType = 'company',
  children,
}) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Close mobile drawer automatically on route changes
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  // Prevent background body scroll while mobile drawer is open
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (mobileMenuOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileMenuOpen]);

  return (
    <div className="authenticated-layout">
      {/* Mobile Backdrop Overlay */}
      {mobileMenuOpen && (
        <div
          className="sidebar-mobile-backdrop"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Sidebar (Full height dark navy on desktop; slide-out drawer on mobile) */}
      <Sidebar
        userType={userType}
        companyName={companyName}
        companyLogo={companyLogo}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Right Column: Top Header + Main Scrollable Content */}
      <div className="authenticated-content-wrapper">
        <Header
          companyName={companyName}
          companyLogo={companyLogo}
          userName={userName}
          userType={userType}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />
        <main className="authenticated-main-content">
          {children}
        </main>
      </div>
    </div>
  );
}
