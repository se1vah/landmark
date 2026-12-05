'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function LogoutButton() {
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const router = useRouter();

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('company_name');
        localStorage.removeItem('company_logo');
      }
      await fetch('/api/logout', {
        method: 'POST',
      });
      router.push('/login');
      router.refresh();
    } catch (err) {
      console.error('Logout error:', err);
      // Fallback redirect
      if (typeof window !== 'undefined') {
        localStorage.removeItem('company_name');
        localStorage.removeItem('company_logo');
      }
      window.location.href = '/login';
    }
  };

  return (
    <button
      onClick={handleLogout}
      disabled={isLoggingOut}
      className="btn-danger-outline"
      title="Sign out of your account"
      id="logout-button"
    >
      {isLoggingOut ? (
        <>
          <div className="spinner spinner-primary" style={{ width: 14, height: 14 }} />
          <span>Signing out...</span>
        </>
      ) : (
        <>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <polyline points="16 17 21 12 16 7" />
            <line x1="21" y1="12" x2="9" y2="12" />
          </svg>
          <span>Sign Out</span>
        </>
      )}
    </button>
  );
}
