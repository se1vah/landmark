'use client';

import { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [activeTab, setActiveTab] = useState('company'); // 'company' | 'staff'
  const [formData, setFormData] = useState({
    email: '',
    password: '',
  });

  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorState, setErrorState] = useState(null); // { type, message }
  const [fieldErrors, setFieldErrors] = useState({});
  const [successNotice, setSuccessNotice] = useState('');

  useEffect(() => {
    if (searchParams.get('registered') === 'true') {
      setSuccessNotice('Account registered successfully! Please log in with your credentials.');
    }
    const reason = searchParams.get('reason');
    if (reason === 'invalid_session' || reason === 'no_session') {
      setErrorState({
        type: 'SESSION_EXPIRED',
        message: 'Your previous session was invalid or the account was not found. Please log in or create an account.',
      });
    } else if (reason === 'all_staff_logout') {
      setActiveTab('staff');
      setErrorState({
        type: 'SESSION_EXPIRED',
        message: 'You have been logged out by your company administrator. Please log in again.',
      });
    } else if (reason === 'db_error') {
      setErrorState({
        type: 'DATABASE_ERROR',
        message: 'Unable to connect to the database. Please verify your database connection and try again.',
      });
    }
  }, [searchParams]);

  const handleTabChange = (tab) => {
    if (tab === activeTab) return;
    setActiveTab(tab);
    setErrorState(null);
    setFieldErrors({});
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));

    // Clear related field error
    if (fieldErrors[name]) {
      setFieldErrors((prev) => ({ ...prev, [name]: null }));
    }
    // Clear global error state when typing
    if (errorState) {
      setErrorState(null);
    }
  };

  const validate = () => {
    const errors = {};
    if (!formData.email.trim()) {
      errors.email = 'Email address is required.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim())) {
      errors.email = 'Please enter a valid email address.';
    }

    if (!formData.password) {
      errors.password = 'Password is required.';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorState(null);
    setSuccessNotice('');

    if (!validate()) {
      return;
    }

    setIsLoading(true);

    try {
      const response = await fetch('/api/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: formData.email.trim(),
          password: formData.password,
          type: activeTab,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        if (data.code === 'EMAIL_NOT_FOUND') {
          setErrorState({
            type: 'EMAIL_NOT_FOUND',
            message: data.message || (activeTab === 'company'
              ? 'Account not found. Please create an account.'
              : 'Staff account not found. Please contact your company administrator.'),
          });
        } else if (data.code === 'WRONG_PASSWORD') {
          setErrorState({
            type: 'WRONG_PASSWORD',
            message: data.message || 'Wrong password',
          });
        } else if (data.code === 'ACCOUNT_INACTIVE') {
          setErrorState({
            type: 'ACCOUNT_INACTIVE',
            message: data.message || (activeTab === 'company'
              ? 'Your company account is inactive. Please contact support.'
              : 'Your staff account is inactive. Please contact your company administrator.'),
          });
        } else {
          setErrorState({
            type: 'GENERAL',
            message: data.message || 'Login failed. Please check your details and try again.',
          });
        }
        setIsLoading(false);
        return;
      }

      // Fetch company details after successful login and store for header display
      if (activeTab === 'company') {
        const companyName = data.company?.company_name || '';
        if (typeof window !== 'undefined') {
          localStorage.setItem('user_type', 'company');
          if (companyName) {
            localStorage.setItem('company_name', companyName);
            localStorage.setItem('user_name', companyName);
          }
        }
        try {
          // Company login: use login email to fetch company details from the Company API
          const compRes = await fetch(`/api/company?email=${encodeURIComponent(formData.email.trim())}`);
          if (compRes.ok) {
            const compData = await compRes.json();
            const fetchedCompanyName = compData.company?.company_name || compData.company_name;
            if (fetchedCompanyName && typeof window !== 'undefined') {
              localStorage.setItem('company_name', fetchedCompanyName);
              localStorage.setItem('user_name', fetchedCompanyName);
            }
          }
        } catch (fetchErr) {
          console.error('Failed to fetch company details from Company API:', fetchErr);
        }
      } else if (activeTab === 'staff') {
        const staffName = data.user?.name || '';
        const companyName = data.user?.company_name || '';
        if (typeof window !== 'undefined') {
          localStorage.setItem('user_type', 'staff');
          if (staffName) {
            localStorage.setItem('user_name', staffName);
          }
          if (companyName) {
            localStorage.setItem('company_name', companyName);
          }
        }
        try {
          // Staff login: use User API to get company_id, then fetch company details from Company API
          const userRes = await fetch(`/api/users?email=${encodeURIComponent(formData.email.trim())}`);
          let companyId = null;
          if (userRes.ok) {
            const userData = await userRes.json();
            companyId = userData.company_id || userData.user?.company_id;
            const fetchedStaffName = userData.user?.name;
            if (fetchedStaffName && typeof window !== 'undefined') {
              localStorage.setItem('user_name', fetchedStaffName);
            }
          }

          if (companyId) {
            const compRes = await fetch(`/api/company?id=${companyId}`);
            if (compRes.ok) {
              const compData = await compRes.json();
              const fetchedCompanyName = compData.company?.company_name || compData.company_name;
              if (fetchedCompanyName && typeof window !== 'undefined') {
                localStorage.setItem('company_name', fetchedCompanyName);
              }
            }
          }
        } catch (fetchErr) {
          console.error('Failed to fetch company details for staff user:', fetchErr);
        }
      }

      // Success: redirect to dashboard
      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      console.error('Login request error:', err);
      setErrorState({
        type: 'NETWORK_ERROR',
        message: 'Could not connect to the server. Please check your network and try again.',
      });
      setIsLoading(false);
    }
  };

  return (
    <div className="auth-container">
      <div className="glass-card">
        {/* Brand Header */}
        <div className="brand-header">
          <div className="brand-icon-box" aria-hidden="true">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
              <polyline points="9 22 9 12 15 12 15 22" />
            </svg>
          </div>
          <div className="brand-badge">Enterprise Portal</div>
          <h1 className="brand-title">LAND MARK ASSOCIATES - MATERIAL MANAGEMENT</h1>
          <p className="brand-subtitle">Portal Authentication System</p>
        </div>

        {/* Success Notice if coming from registration */}
        {successNotice && (
          <div className="alert-box alert-success" role="alert">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 1 }}>
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
              <polyline points="22 4 12 14.01 9 11.01" />
            </svg>
            <div>
              <strong>Registration Complete!</strong>
              <div style={{ marginTop: 2 }}>{successNotice}</div>
            </div>
          </div>
        )}

        {/* Error Notice */}
        {errorState && (
          <div
            className={`alert-box ${errorState.type === 'ACCOUNT_INACTIVE' ? 'alert-warning' : 'alert-error'}`}
            role="alert"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 2 }}>
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 600 }}>{errorState.message}</div>
            </div>
          </div>
        )}

        {/* Login Form */}
        <form onSubmit={handleSubmit} noValidate>
          {/* Company and Staff Tabs */}
          <div className="auth-tabs" role="tablist" aria-label="Select login account type">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'company'}
              id="tab-company"
              className={`auth-tab-btn ${activeTab === 'company' ? 'active' : ''}`}
              onClick={() => handleTabChange('company')}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                <polyline points="9 22 9 12 15 12 15 22" />
              </svg>
              <span>Company</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'staff'}
              id="tab-staff"
              className={`auth-tab-btn ${activeTab === 'staff' ? 'active' : ''}`}
              onClick={() => handleTabChange('staff')}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
              <span>Staff</span>
            </button>
          </div>

          {/* Email Input */}
          <div className="form-group">
            <label className="form-label" htmlFor="email-input">
              <span>Email Address</span>
              <span className="required-badge">*</span>
            </label>
            <div className="input-wrapper">
              <span className="input-icon">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                  <polyline points="22,6 12,13 2,6" />
                </svg>
              </span>
              <input
                id="email-input"
                name="email"
                type="email"
                autoComplete="email"
                placeholder={activeTab === 'company' ? 'company@example.com' : 'staff@example.com'}
                className="form-input"
                style={{ fontFamily: 'var(--font-sans)' }}
                value={formData.email}
                onChange={handleChange}
                disabled={isLoading}
              />
            </div>
            {fieldErrors.email && (
              <div style={{ color: 'var(--rose-600)', fontSize: '0.8rem', marginTop: 4, fontWeight: 500 }}>
                {fieldErrors.email}
              </div>
            )}
          </div>

          {/* Password Input */}
          <div className="form-group">
            <label className="form-label" htmlFor="password-input">
              <span>Password</span>
              <span className="required-badge">*</span>
            </label>
            <div className="input-wrapper">
              <span className="input-icon">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
              </span>
              <input
                id="password-input"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="Enter account password"
                className="form-input"
                style={{ paddingRight: 40, fontFamily: 'var(--font-sans)' }}
                value={formData.password}
                onChange={handleChange}
                disabled={isLoading}
              />
              <button
                type="button"
                className="toggle-password-btn"
                onClick={() => setShowPassword(!showPassword)}
                title={showPassword ? 'Hide password' : 'Show password'}
                tabIndex={-1}
              >
                {showPassword ? (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                    <line x1="1" y1="1" x2="23" y2="23" />
                  </svg>
                ) : (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                )}
              </button>
            </div>
            {fieldErrors.password && (
              <div style={{ color: 'var(--rose-600)', fontSize: '0.8rem', marginTop: 4, fontWeight: 500 }}>
                {fieldErrors.password}
              </div>
            )}
          </div>

          {/* Submit Button */}
          <button
            id="login-submit-button"
            type="submit"
            className="btn-primary"
            disabled={isLoading}
            style={{ marginTop: 8 }}
          >
            {isLoading ? (
              <>
                <div className="spinner" />
                <span>Signing in...</span>
              </>
            ) : (
              <>
                <span>Sign In to Portal</span>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
                  <polyline points="10 17 15 12 10 7" />
                  <line x1="15" y1="12" x2="3" y2="12" />
                </svg>
              </>
            )}
          </button>
        </form>

        {/* Footer Link to Register (Company only - hidden) or Staff Notice */}
        <div
          className="auth-footer"
          style={activeTab === 'company' ? { display: 'none' } : undefined}
          aria-hidden={activeTab === 'company' ? true : undefined}
        >
          {activeTab === 'company' ? (
            <>
              Don&apos;t have an account?{' '}
              <Link href="/register" className="auth-link" id="create-account-link">
                Create Account
              </Link>
            </>
          ) : (
            <span className="auth-staff-notice" id="staff-creation-notice">
              Staff accounts can only be created by companies.
            </span>
          )}
        </div>
      </div>

      <footer className="app-footer">
        © 2026 LAND MARK ASSOCIATES - MATERIAL MANAGEMENT · Secure System
      </footer>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="auth-container">
          <div className="glass-card" style={{ textAlign: 'center', padding: '60px 20px' }}>
            <div className="spinner spinner-primary" style={{ margin: '0 auto 16px' }} />
            <div style={{ color: 'var(--slate-500)', fontSize: '0.9rem' }}>Loading Portal...</div>
          </div>
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}

