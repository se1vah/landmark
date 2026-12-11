'use client';

import { useState, useEffect, useRef } from 'react';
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
  const isForcingLogoutRef = useRef(false);

  // Listen for admin-initiated All Staff Logout SSE events when signed in as staff
  useEffect(() => {
    if (userType !== 'staff' || typeof window === 'undefined' || typeof EventSource === 'undefined') {
      return undefined;
    }

    const eventSource = new EventSource('/api/all-staff-logout');

    const handleForceLogout = async () => {
      if (isForcingLogoutRef.current) return;
      isForcingLogoutRef.current = true;
      eventSource.close();

      let cleared = false;
      try {
        const res = await fetch('/api/logout', { method: 'POST', cache: 'no-store' });
        cleared = res.ok;
      } catch {
        cleared = false;
      }

      if (cleared) {
        window.location.replace('/login?reason=all_staff_logout');
      } else {
        window.location.replace('/api/logout?reason=all_staff_logout');
      }
    };

    eventSource.addEventListener('force-logout', handleForceLogout);

    return () => {
      eventSource.removeEventListener('force-logout', handleForceLogout);
      eventSource.close();
    };
  }, [userType]);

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
