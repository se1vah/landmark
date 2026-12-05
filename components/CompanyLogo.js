'use client';

import { useState, useEffect } from 'react';
import {
  COMPANY_LOGO_UPDATED_EVENT,
  getCachedCompanyLogo,
  setCachedCompanyLogo,
} from '@/lib/imageUpload';

/**
 * Centralized Company Logo component.
 * Renders the saved Base64 Data URL company logo wherever displayed,
 * listens for live updates from Profile Settings, and falls back to a
 * clean placeholder SVG when no logo is uploaded.
 */
export default function CompanyLogo({
  logo: initialLogo = undefined,
  companyName = 'Company',
  className = '',
  style = undefined,
  fallback = null,
}) {
  const [logoSrc, setLogoSrc] = useState(
    initialLogo !== undefined ? initialLogo || '' : ''
  );

  useEffect(() => {
    if (initialLogo !== undefined) {
      const normalized = initialLogo || '';
      setLogoSrc(normalized);
      setCachedCompanyLogo(normalized, { broadcast: false });
    } else {
      const cached = getCachedCompanyLogo();
      if (cached) {
        setLogoSrc(cached);
      }
    }
  }, [initialLogo]);

  useEffect(() => {
    const handleLogoUpdated = (e) => {
      const nextLogo = e?.detail?.company_logo || '';
      setLogoSrc(nextLogo);
    };
    window.addEventListener(COMPANY_LOGO_UPDATED_EVENT, handleLogoUpdated);
    return () => {
      window.removeEventListener(COMPANY_LOGO_UPDATED_EVENT, handleLogoUpdated);
    };
  }, []);

  if (logoSrc) {
    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src={logoSrc}
        alt={`${companyName || 'Company'} Logo`}
        className={`company-logo-img ${className}`.trim()}
        style={style}
      />
    );
  }

  if (fallback) {
    return fallback;
  }

  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <polyline points="9 22 9 12 15 12 15 22" />
    </svg>
  );
}
