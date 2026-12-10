'use client';

import Link from 'next/link';

export default function MoreSettingsView() {
  return (
    <div className="um-page-container">
      {/* Header */}
      <div className="um-header">
        <div className="um-header-content">
          <div className="um-badge">
            <span className="um-badge-dot" />
            <span>COMPANY CONFIGURATION</span>
          </div>
          <h1 className="um-title">More Settings</h1>
          <p className="um-subtitle">
            Additional application preferences and company configuration shortcuts
          </p>
        </div>
      </div>

      {/* Moved Banking & Signature Info Card */}
      <div className="um-card">
        <div className="um-card-header">
          <div className="um-card-icon">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 21h18" />
              <path d="M3 10h18" />
              <path d="M5 6l7-3 7 3" />
              <path d="M4 10v11" />
              <path d="M20 10v11" />
              <path d="M8 14v3" />
              <path d="M12 14v3" />
              <path d="M16 14v3" />
            </svg>
          </div>
          <div>
            <h2 className="um-card-title">Banking &amp; Signature Moved to Profile Settings</h2>
            <p className="um-card-subtitle">
              Company bank account details, payment QR code, and authorized signature are now accessed and managed in Profile Settings using your Company ID
            </p>
          </div>
        </div>

        <div className="um-form-body" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16 }}>
          <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--slate-600)', maxWidth: 620, lineHeight: 1.6 }}>
            To view or update your Bank Name, Account Name, Account Number, IFSC Code, Payment QR Code, or Authorized Signature, open the Profile Settings page.
          </p>

          <Link
            href="/profile-settings"
            className="btn-primary"
            style={{ width: 'auto', padding: '0 22px', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 8 }}
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </svg>
            <span>Go to Profile Settings</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
