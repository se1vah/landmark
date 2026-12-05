'use client';

import { useState, useEffect } from 'react';
import CompanyLogo from '@/components/CompanyLogo';

export default function Header({
  companyName: initialCompanyName = '',
  companyLogo: initialCompanyLogo = undefined,
  userName: initialUserName = '',
  userType: initialUserType = 'company',
}) {
  const [companyName, setCompanyName] = useState(initialCompanyName || '');
  const [userName, setUserName] = useState(initialUserName || '');
  const [userType, setUserType] = useState(initialUserType || 'company');

  useEffect(() => {
    if (initialCompanyName) setCompanyName(initialCompanyName);
    if (initialUserName) setUserName(initialUserName);
    if (initialUserType) setUserType(initialUserType);

    if (typeof window !== 'undefined') {
      const storedComp = localStorage.getItem('company_name');
      const storedUser = localStorage.getItem('user_name');
      const storedType = localStorage.getItem('user_type');

      if (initialCompanyName) {
        localStorage.setItem('company_name', initialCompanyName);
      } else if (storedComp) {
        setCompanyName(storedComp);
      }

      if (initialUserName) {
        localStorage.setItem('user_name', initialUserName);
      } else if (storedUser) {
        setUserName(storedUser);
      }

      if (initialUserType) {
        localStorage.setItem('user_type', initialUserType);
      } else if (storedType) {
        setUserType(storedType);
      }
    }
  }, [initialCompanyName, initialUserName, initialUserType]);

  // Determine welcome name based on logged-in user type:
  // If Company: Welcome, Company Name
  // If Staff: Welcome, Staff Name
  const welcomeName = userType === 'staff'
    ? (userName || 'Staff')
    : (companyName || 'Company');

  return (
    <header className="dashboard-navbar">
      <div className="navbar-inner">
        <div className="navbar-brand">
          <div className="navbar-logo-icon">
            <CompanyLogo
              logo={initialCompanyLogo}
              companyName={companyName}
            />
          </div>
          <div>
            <div className="navbar-title">{companyName || 'Centering Materials'}</div>
            <div className="navbar-subtitle">Centering Materials Management</div>
          </div>
        </div>

        {/* Top-right section: Welcome message */}
        <div className="navbar-welcome-section" id="header-user-welcome">
          <div className="navbar-welcome-pill">
            <span className="navbar-welcome-icon" aria-hidden="true">
              {userType === 'staff' ? (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
              ) : (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 21h18" />
                  <path d="M5 21V7l8-4v18" />
                  <path d="M19 21V11l-6-4" />
                  <path d="M9 9h1" />
                  <path d="M9 13h1" />
                  <path d="M9 17h1" />
                </svg>
              )}
            </span>
            <span className="navbar-welcome-text">
              Welcome, <strong className="navbar-welcome-name">{welcomeName}</strong>
            </span>
          </div>
        </div>
      </div>
    </header>
  );
}

