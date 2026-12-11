'use client';

import { useState, useMemo } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import CompanyLogo from '@/components/CompanyLogo';

const DASHBOARD_ITEM = {
  id: 'dashboard',
  name: 'Dashboard',
  href: '/dashboard',
  icon: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7" />
      <rect x="14" y="3" width="7" height="7" />
      <rect x="14" y="14" width="7" height="7" />
      <rect x="3" y="14" width="7" height="7" />
    </svg>
  ),
};

const MENU_GROUPS = [
  {
    id: 'parties-vendors',
    name: 'Parties & Vendors',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    ),
    items: [
      {
        name: 'Parties & Sites',
        href: '/parties',
        matchPaths: ['/sites'],
        icon: (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
            <circle cx="12" cy="10" r="3" />
          </svg>
        ),
      },
      {
        name: 'Vendors',
        href: '/vendors',
        icon: (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 9l1-5h16l1 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9z" />
            <line x1="3" y1="9" x2="21" y2="9" />
            <path d="M9 22V12h6v10" />
          </svg>
        ),
      },
    ],
  },
  {
    id: 'transactions',
    name: 'Transactions',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1z" />
        <line x1="8" y1="8" x2="16" y2="8" />
        <line x1="8" y1="12" x2="16" y2="12" />
        <line x1="8" y1="16" x2="12" y2="16" />
      </svg>
    ),
    items: [
      {
        name: 'Quotations',
        href: '/quotation',
        icon: (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <polyline points="14 2 14 8 20 8" />
            <line x1="16" y1="13" x2="8" y2="13" />
            <line x1="16" y1="17" x2="8" y2="17" />
            <polyline points="10 9 9 9 8 9" />
          </svg>
        ),
      },
      {
        name: 'Challans',
        href: '/challan',
        icon: (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
            <rect x="8" y="2" width="8" height="4" rx="1" ry="1" />
            <path d="M9 14l2 2 4-4" />
          </svg>
        ),
      },
      {
        name: 'Invoices',
        href: '/invoices',
        icon: (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <polyline points="14 2 14 8 20 8" />
            <line x1="12" y1="18" x2="12" y2="12" />
            <line x1="9" y1="15" x2="15" y2="15" />
          </svg>
        ),
      },
      {
        name: 'Payments',
        href: '/payments',
        icon: (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="1" y="4" width="22" height="16" rx="2" ry="2" />
            <line x1="1" y1="10" x2="23" y2="10" />
          </svg>
        ),
      },
    ],
  },
  {
    id: 'inventory',
    name: 'Inventory',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
        <path d="m3.3 7 8.7 5 8.7-5" />
        <path d="M12 22V12" />
      </svg>
    ),
    items: [
      {
        name: 'Materials',
        href: '/materials',
        icon: (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
          </svg>
        ),
      },
      {
        name: 'Stock Information',
        href: '/stock-information',
        icon: (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 3v18h18" />
            <path d="M18 17V9" />
            <path d="M13 17V5" />
            <path d="M8 17v-3" />
          </svg>
        ),
      },
    ],
  },
  {
    id: 'administration',
    name: 'Administration',
    companyOnly: true,
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
      </svg>
    ),
    items: [
      {
        name: 'Staff Management',
        href: '/user-management',
        matchPaths: ['/users', '/users-management'],
        companyOnly: true,
        icon: (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <line x1="19" y1="8" x2="19" y2="14" />
            <line x1="22" y1="11" x2="16" y2="11" />
          </svg>
        ),
      },
      {
        name: 'Activity History',
        href: '/activity-history',
        companyOnly: true,
        icon: (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
            <path d="M3 3v5h5" />
            <path d="M12 7v5l3 2" />
          </svg>
        ),
      },
    ],
  },
  {
    id: 'settings',
    name: 'Settings',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <line x1="4" y1="21" x2="4" y2="14" />
        <line x1="4" y1="10" x2="4" y2="3" />
        <line x1="12" y1="21" x2="12" y2="12" />
        <line x1="12" y1="8" x2="12" y2="3" />
        <line x1="20" y1="21" x2="20" y2="16" />
        <line x1="20" y1="12" x2="20" y2="3" />
        <line x1="1" y1="14" x2="7" y2="14" />
        <line x1="9" y1="8" x2="15" y2="8" />
        <line x1="17" y1="16" x2="23" y2="16" />
      </svg>
    ),
    items: [
      {
        name: 'Profile',
        href: '/profile-settings',
        icon: (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
            <circle cx="12" cy="7" r="4" />
          </svg>
        ),
      },
    ],
  },
];

const SIGN_OUT_ICON = (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <polyline points="16 17 21 12 16 7" />
    <line x1="21" y1="12" x2="9" y2="12" />
  </svg>
);

function isMenuItemActive(item, pathname) {
  if (!pathname) return false;
  const targets = [item.href, ...(item.matchPaths || [])];
  return targets.some(
    (target) => pathname === target || (target !== '/' && pathname.startsWith(`${target}/`))
  );
}

export default function Sidebar({
  userType = 'company',
  companyName = '',
  companyLogo = '',
  mobileOpen = false,
  onCloseMobile = null,
}) {
  const pathname = usePathname();
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  // Filter group and sub-items according to existing role-based visibility rules
  const visibleGroups = useMemo(() => {
    return MENU_GROUPS.filter((group) => !(group.companyOnly && userType !== 'company'))
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => {
          if (item.companyOnly && userType !== 'company') {
            return false;
          }
          return true;
        }),
      }))
      .filter((group) => group.items.length > 0);
  }, [userType]);

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('company_name');
        localStorage.removeItem('company_logo');
        localStorage.removeItem('user_name');
        localStorage.removeItem('user_type');
      }
      await fetch('/api/logout', {
        method: 'POST',
      });
      window.location.href = '/login';
    } catch (err) {
      console.error('Logout error:', err);
      if (typeof window !== 'undefined') {
        localStorage.removeItem('company_name');
        localStorage.removeItem('company_logo');
        localStorage.removeItem('user_name');
        localStorage.removeItem('user_type');
      }
      window.location.href = '/login';
    }
  };

  const normalizedQuery = searchQuery.toLowerCase().trim();
  const isSearching = Boolean(normalizedQuery);

  const showDashboard = !isSearching || DASHBOARD_ITEM.name.toLowerCase().includes(normalizedQuery);

  const filteredGroups = useMemo(() => {
    if (!isSearching) return visibleGroups;
    return visibleGroups
      .map((group) => {
        const groupMatches = group.name.toLowerCase().includes(normalizedQuery);
        if (groupMatches) return group;
        const matchingItems = group.items.filter((item) =>
          item.name.toLowerCase().includes(normalizedQuery)
        );
        if (matchingItems.length === 0) return null;
        return { ...group, items: matchingItems };
      })
      .filter(Boolean);
  }, [visibleGroups, isSearching, normalizedQuery]);

  const showSignOut = !isSearching || 'sign out'.includes(normalizedQuery);
  const hasAnyResults = showDashboard || filteredGroups.length > 0 || showSignOut;
  const isDashboardActive = isMenuItemActive(DASHBOARD_ITEM, pathname);

  return (
    <aside
      className={`app-sidebar ${mobileOpen ? 'mobile-open' : ''}`}
      aria-label="Main Navigation"
    >
      {/* Sidebar Company Branding Header (Desktop + Mobile Drawer) */}
      <div className="sidebar-brand-header">
        <div className="sidebar-brand-main">
          <div className="sidebar-brand-logo">
            <CompanyLogo logo={companyLogo} companyName={companyName} />
          </div>
          <div className="sidebar-brand-copy">
            <div className="sidebar-brand-name">{companyName || 'Centering Materials'}</div>
            <div className="sidebar-brand-sub">Centering Materials Management</div>
          </div>
        </div>
        {onCloseMobile && (
          <button
            type="button"
            className="sidebar-mobile-close-btn"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        )}
      </div>

      {/* Search Input */}
      <div className="sidebar-search-box">
        <div className="sidebar-search-wrapper">
          <span className="sidebar-search-icon" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          </span>
          <input
            type="text"
            className="sidebar-search-input"
            placeholder="Search Menu"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search Menu"
          />
          {searchQuery && (
            <button
              type="button"
              className="sidebar-search-clear"
              onClick={() => setSearchQuery('')}
              title="Clear search"
              aria-label="Clear search"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* Grouped Navigation Menu */}
      <nav className="sidebar-nav">
        {hasAnyResults ? (
          <div className="sidebar-sections">
            <ul className="sidebar-menu-list">
              {/* Individual Top Item: Dashboard */}
              {showDashboard && (
                <li key={DASHBOARD_ITEM.href}>
                  <Link
                    href={DASHBOARD_ITEM.href}
                    className={`sidebar-nav-item ${isDashboardActive ? 'active' : ''}`}
                    aria-current={isDashboardActive ? 'page' : undefined}
                    onClick={() => onCloseMobile && onCloseMobile()}
                  >
                    <span className="sidebar-item-icon">{DASHBOARD_ITEM.icon}</span>
                    <span className="sidebar-item-label">{DASHBOARD_ITEM.name}</span>
                    {isDashboardActive && <span className="sidebar-active-indicator" aria-hidden="true" />}
                  </Link>
                </li>
              )}

              {/* Always-Expanded Parent Groups */}
              {filteredGroups.map((group) => {
                const hasActiveChild = group.items.some((item) => isMenuItemActive(item, pathname));

                return (
                  <li key={group.id} className="sidebar-group">
                    <div
                      id={`sidebar-group-btn-${group.id}`}
                      className={`sidebar-nav-item sidebar-nav-button sidebar-group-trigger ${
                        hasActiveChild ? 'has-active' : ''
                      } expanded`}
                      style={{ cursor: 'default' }}
                    >
                      <span className="sidebar-item-icon">{group.icon}</span>
                      <span className="sidebar-item-label">{group.name}</span>
                      <span
                        className="sidebar-group-chevron expanded"
                        aria-hidden="true"
                      >
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="9 18 15 12 9 6" />
                        </svg>
                      </span>
                    </div>

                    <ul
                      id={`sidebar-group-menu-${group.id}`}
                      className="sidebar-submenu-list"
                    >
                      {group.items.map((item) => {
                        const isActive = isMenuItemActive(item, pathname);
                        return (
                          <li key={item.href}>
                            <Link
                              href={item.href}
                              className={`sidebar-nav-item sidebar-subnav-item ${isActive ? 'active' : ''}`}
                              aria-current={isActive ? 'page' : undefined}
                              onClick={() => onCloseMobile && onCloseMobile()}
                            >
                              <span className="sidebar-item-icon">{item.icon}</span>
                              <span className="sidebar-item-label">{item.name}</span>
                              {isActive && (
                                <span className="sidebar-active-indicator" aria-hidden="true" />
                              )}
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </li>
                );
              })}
            </ul>

            {/* Sign Out at bottom */}
            {showSignOut && (
              <div className="sidebar-signout-section">
                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={isLoggingOut}
                  className="sidebar-nav-item sidebar-nav-button sidebar-signout-item"
                  id="sidebar-signout-button"
                  title="Sign out of your account"
                >
                  <span className="sidebar-item-icon">
                    {isLoggingOut ? (
                      <div className="spinner spinner-primary" style={{ width: 16, height: 16 }} />
                    ) : (
                      SIGN_OUT_ICON
                    )}
                  </span>
                  <span className="sidebar-item-label">
                    {isLoggingOut ? 'Signing out...' : 'Sign Out'}
                  </span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="sidebar-no-results">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.5, marginBottom: 6 }}>
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <div>No menu found</div>
          </div>
        )}
      </nav>
    </aside>
  );
}
