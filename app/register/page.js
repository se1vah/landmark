'use client';

import { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [formData, setFormData] = useState({
    company_name: '',
    phone: '',
    email: '',
    password: '',
    confirmPassword: '',
    gstin: '',
    pan_number: '',
    address_line1: '',
    address_line2: '',
    city: '',
    district: '',
    state: '',
    pincode: '',
  });

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [serverError, setServerError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  // Dynamic status: when GSTIN Number is entered, PAN and address fields become mandatory
  const hasGstin = Boolean(formData.gstin && formData.gstin.trim().length > 0);

  // Prefill email if passed via query params from login page
  useEffect(() => {
    const emailParam = searchParams.get('email');
    if (emailParam) {
      setFormData((prev) => ({ ...prev, email: emailParam }));
    }
  }, [searchParams]);

  const handleChange = (e) => {
    let { name, value } = e.target;
    if (name === 'gstin' || name === 'pan_number') {
      value = value.toUpperCase();
    }
    setFormData((prev) => ({ ...prev, [name]: value }));

    if (name === 'gstin') {
      if (!value.trim()) {
        // GSTIN was cleared: clear required errors for the 7 dynamically required fields if empty
        setFieldErrors((prev) => {
          const next = { ...prev };
          delete next.gstin;
          const dynamicFields = ['pan_number', 'address_line1', 'address_line2', 'city', 'district', 'state', 'pincode'];
          dynamicFields.forEach((field) => {
            if (!formData[field] || !formData[field].trim()) {
              delete next[field];
            }
          });
          return next;
        });
      } else {
        if (fieldErrors.gstin) {
          setFieldErrors((prev) => ({ ...prev, gstin: null }));
        }
      }
    } else if (fieldErrors[name]) {
      setFieldErrors((prev) => ({ ...prev, [name]: null }));
    }

    if (serverError) {
      setServerError('');
    }
  };

  const validate = () => {
    const errors = {};

    // Required: Company Name
    if (!formData.company_name.trim()) {
      errors.company_name = 'Company Name is required.';
    } else if (formData.company_name.trim().length > 100) {
      errors.company_name = 'Company Name cannot exceed 100 characters.';
    }

    // Required: Phone (10 digits)
    const phoneDigits = formData.phone.trim().replace(/\D/g, '');
    if (!formData.phone.trim()) {
      errors.phone = 'Phone number is required.';
    } else if (phoneDigits.length !== 10) {
      errors.phone = 'Phone number must be exactly 10 digits.';
    }

    // Required: Email
    if (!formData.email.trim()) {
      errors.email = 'Email address is required.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim())) {
      errors.email = 'Please enter a valid email address.';
    } else if (formData.email.trim().length > 150) {
      errors.email = 'Email cannot exceed 150 characters.';
    }

    // Required: Password
    if (!formData.password) {
      errors.password = 'Password is required.';
    } else if (formData.password.length < 6) {
      errors.password = 'Password must be at least 6 characters.';
    }

    // Required: Confirm Password
    if (!formData.confirmPassword) {
      errors.confirmPassword = 'Confirm Password is required.';
    } else if (formData.password !== formData.confirmPassword) {
      errors.confirmPassword = 'Passwords do not match.';
    }

    // Optional: GSTIN (max 15 characters)
    if (formData.gstin.trim() && formData.gstin.trim().length > 15) {
      errors.gstin = 'GSTIN cannot exceed 15 characters.';
    }

    // Dynamic requirements based on GSTIN:
    // If GSTIN Number is entered, PAN Number, Address Line 1, Address Line 2,
    // City, District, State, and Pincode become mandatory (Required).
    // If GSTIN is empty, these fields remain optional.

    // PAN Number
    if (hasGstin) {
      if (!formData.pan_number.trim()) {
        errors.pan_number = 'PAN Number is required.';
      } else if (formData.pan_number.trim().length > 10) {
        errors.pan_number = 'PAN Number cannot exceed 10 characters.';
      }
    } else if (formData.pan_number.trim() && formData.pan_number.trim().length > 10) {
      errors.pan_number = 'PAN Number cannot exceed 10 characters.';
    }

    // Address Line 1
    if (hasGstin) {
      if (!formData.address_line1.trim()) {
        errors.address_line1 = 'Address Line 1 is required.';
      } else if (formData.address_line1.trim().length > 255) {
        errors.address_line1 = 'Address Line 1 cannot exceed 255 characters.';
      }
    } else if (formData.address_line1.trim() && formData.address_line1.trim().length > 255) {
      errors.address_line1 = 'Address Line 1 cannot exceed 255 characters.';
    }

    // Address Line 2
    if (hasGstin) {
      if (!formData.address_line2.trim()) {
        errors.address_line2 = 'Address Line 2 is required.';
      } else if (formData.address_line2.trim().length > 255) {
        errors.address_line2 = 'Address Line 2 cannot exceed 255 characters.';
      }
    } else if (formData.address_line2.trim() && formData.address_line2.trim().length > 255) {
      errors.address_line2 = 'Address Line 2 cannot exceed 255 characters.';
    }

    // City
    if (hasGstin) {
      if (!formData.city.trim()) {
        errors.city = 'City is required.';
      } else if (formData.city.trim().length > 100) {
        errors.city = 'City cannot exceed 100 characters.';
      }
    } else if (formData.city.trim() && formData.city.trim().length > 100) {
      errors.city = 'City cannot exceed 100 characters.';
    }

    // District
    if (hasGstin) {
      if (!formData.district.trim()) {
        errors.district = 'District is required.';
      } else if (formData.district.trim().length > 100) {
        errors.district = 'District cannot exceed 100 characters.';
      }
    } else if (formData.district.trim() && formData.district.trim().length > 100) {
      errors.district = 'District cannot exceed 100 characters.';
    }

    // State
    if (hasGstin) {
      if (!formData.state.trim()) {
        errors.state = 'State is required.';
      } else if (formData.state.trim().length > 100) {
        errors.state = 'State cannot exceed 100 characters.';
      }
    } else if (formData.state.trim() && formData.state.trim().length > 100) {
      errors.state = 'State cannot exceed 100 characters.';
    }

    // Pincode
    if (hasGstin) {
      if (!formData.pincode.trim()) {
        errors.pincode = 'Pincode is required.';
      } else if (!/^\d{6}$/.test(formData.pincode.trim())) {
        errors.pincode = 'Pincode must be exactly 6 digits.';
      }
    } else if (formData.pincode.trim() && !/^\d{6}$/.test(formData.pincode.trim())) {
      errors.pincode = 'Pincode must be exactly 6 digits.';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setServerError('');
    setSuccessMessage('');

    if (!validate()) {
      // Scroll to the first error
      window.scrollTo({ top: 100, behavior: 'smooth' });
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await fetch('/api/create-account', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(formData),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        setServerError(data.message || 'Failed to create account. Please check the form and try again.');
        setIsSubmitting(false);
        return;
      }

      // Success
      setSuccessMessage('Registration successful! Redirecting to login...');
      setTimeout(() => {
        router.push('/login?registered=true');
      }, 1500);
    } catch (err) {
      console.error('Registration submit error:', err);
      setServerError('An unexpected network error occurred. Please try again.');
      setIsSubmitting(false);
    }
  };

  return (
    <div className="register-container">
      <div className="glass-card">
        {/* Header */}
        <div className="brand-header" style={{ marginBottom: 24 }}>
          <div className="brand-icon-box" aria-hidden="true">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
              <circle cx="8.5" cy="7" r="4" />
              <line x1="20" y1="8" x2="20" y2="14" />
              <line x1="23" y1="11" x2="17" y2="11" />
            </svg>
          </div>
          <div className="brand-badge">Company Onboarding</div>
          <h1 className="brand-title">Create Company Account</h1>
          <p className="brand-subtitle">
            Register your company to access the Landmark Associates centering materials portal
          </p>
        </div>

        {/* Global Server Error Alert */}
        {serverError && (
          <div className="alert-box alert-error" role="alert">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 2 }}>
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
            <div style={{ flex: 1, fontWeight: 600 }}>{serverError}</div>
          </div>
        )}

        {/* Success Alert */}
        {successMessage && (
          <div className="alert-box alert-success" role="alert">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 2 }}>
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
              <polyline points="22 4 12 14.01 9 11.01" />
            </svg>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 700 }}>Account Created!</div>
              <div style={{ marginTop: 2 }}>{successMessage}</div>
            </div>
          </div>
        )}

        {/* Registration Form */}
        <form onSubmit={handleSubmit} noValidate>
          {/* Section 1: Required Company Details */}
          <div className="form-section">
            <div className="section-header">
              <span className="section-badge-icon">1</span>
              <div>
                <h2 className="section-title">Required Credentials</h2>
                <span className="section-description">Core details required for company identification and login</span>
              </div>
            </div>

            {/* Company Name */}
            <div className="form-group">
              <label className="form-label" htmlFor="company-name">
                <span>Company Name</span>
                <span className="required-badge">Required</span>
              </label>
              <div className="input-wrapper">
                <span className="input-icon">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="2" y="7" width="20" height="14" rx="2" ry="2" />
                    <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
                  </svg>
                </span>
                <input
                  id="company-name"
                  name="company_name"
                  type="text"
                  maxLength={100}
                  placeholder="e.g. Apex Infrastructures & Centering Works"
                  className={`form-input ${fieldErrors.company_name ? 'input-error' : ''}`}
                  value={formData.company_name}
                  onChange={handleChange}
                  disabled={isSubmitting}
                />
              </div>
              {fieldErrors.company_name && (
                <div style={{ color: 'var(--rose-600)', fontSize: '0.8rem', marginTop: 4, fontWeight: 500 }}>
                  {fieldErrors.company_name}
                </div>
              )}
            </div>

            {/* Phone & Email Row */}
            <div className="form-grid-2">
              <div className="form-group">
                <label className="form-label" htmlFor="phone-input">
                  <span>Phone Number (10 digits)</span>
                  <span className="required-badge">Required</span>
                </label>
                <div className="input-wrapper">
                  <span className="input-icon">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                    </svg>
                  </span>
                  <input
                    id="phone-input"
                    name="phone"
                    type="tel"
                    maxLength={10}
                    placeholder="9876543210"
                    className={`form-input ${fieldErrors.phone ? 'input-error' : ''}`}
                    value={formData.phone}
                    onChange={handleChange}
                    disabled={isSubmitting}
                  />
                </div>
                {fieldErrors.phone && (
                  <div style={{ color: 'var(--rose-600)', fontSize: '0.8rem', marginTop: 4, fontWeight: 500 }}>
                    {fieldErrors.phone}
                  </div>
                )}
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="email-register">
                  <span>Official Email Address</span>
                  <span className="required-badge">Required</span>
                </label>
                <div className="input-wrapper">
                  <span className="input-icon">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                      <polyline points="22,6 12,13 2,6" />
                    </svg>
                  </span>
                  <input
                    id="email-register"
                    name="email"
                    type="email"
                    maxLength={150}
                    placeholder="info@company.com"
                    className={`form-input ${fieldErrors.email ? 'input-error' : ''}`}
                    value={formData.email}
                    onChange={handleChange}
                    disabled={isSubmitting}
                  />
                </div>
                {fieldErrors.email && (
                  <div style={{ color: 'var(--rose-600)', fontSize: '0.8rem', marginTop: 4, fontWeight: 500 }}>
                    {fieldErrors.email}
                  </div>
                )}
              </div>
            </div>

            {/* Password and Confirm Password Row */}
            <div className="form-grid-2">
              <div className="form-group">
                <label className="form-label" htmlFor="password-register">
                  <span>Password (min. 6 characters)</span>
                  <span className="required-badge">Required</span>
                </label>
                <div className="input-wrapper">
                  <span className="input-icon">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </svg>
                  </span>
                  <input
                    id="password-register"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Create secure password"
                    className={`form-input ${fieldErrors.password ? 'input-error' : ''}`}
                    style={{ paddingRight: 40 }}
                    value={formData.password}
                    onChange={handleChange}
                    disabled={isSubmitting}
                  />
                  <button
                    type="button"
                    className="toggle-password-btn"
                    onClick={() => setShowPassword(!showPassword)}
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

              <div className="form-group">
                <label className="form-label" htmlFor="confirm-password">
                  <span>Confirm Password</span>
                  <span className="required-badge">Required</span>
                </label>
                <div className="input-wrapper">
                  <span className="input-icon">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </svg>
                  </span>
                  <input
                    id="confirm-password"
                    name="confirmPassword"
                    type={showConfirmPassword ? 'text' : 'password'}
                    placeholder="Repeat password"
                    className={`form-input ${fieldErrors.confirmPassword ? 'input-error' : ''}`}
                    style={{ paddingRight: 40 }}
                    value={formData.confirmPassword}
                    onChange={handleChange}
                    disabled={isSubmitting}
                  />
                  <button
                    type="button"
                    className="toggle-password-btn"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    tabIndex={-1}
                  >
                    {showConfirmPassword ? (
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
                {fieldErrors.confirmPassword && (
                  <div style={{ color: 'var(--rose-600)', fontSize: '0.8rem', marginTop: 4, fontWeight: 500 }}>
                    {fieldErrors.confirmPassword}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Section 2: Business & Tax Identification */}
          <div className="form-section">
            <div className="section-header">
              <span className="section-badge-icon">2</span>
              <div>
                <h2 className="section-title">Business & Tax Identification</h2>
                <span className="section-description">
                  {hasGstin
                    ? 'Tax compliance identifiers (PAN is required when GSTIN is entered)'
                    : 'Optional tax compliance identifiers'}
                </span>
              </div>
            </div>

            <div className="form-grid-2">
              <div className="form-group">
                <label className="form-label" htmlFor="gstin-input">
                  <span>GSTIN Number</span>
                  <span className="optional-badge">Optional (15 chars)</span>
                </label>
                <div className="input-wrapper">
                  <input
                    id="gstin-input"
                    name="gstin"
                    type="text"
                    maxLength={15}
                    placeholder="e.g. 33AAAAA0000A1Z5"
                    className={`form-input no-icon ${fieldErrors.gstin ? 'input-error' : ''}`}
                    value={formData.gstin}
                    onChange={handleChange}
                    disabled={isSubmitting}
                    style={{ textTransform: 'uppercase' }}
                  />
                </div>
                {fieldErrors.gstin && (
                  <div style={{ color: 'var(--rose-600)', fontSize: '0.8rem', marginTop: 4, fontWeight: 500 }}>
                    {fieldErrors.gstin}
                  </div>
                )}
                {hasGstin && !fieldErrors.gstin && (
                  <div style={{
                    marginTop: 6,
                    fontSize: '0.78rem',
                    color: '#0284c7',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6
                  }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="16" x2="12" y2="12" />
                      <line x1="12" y1="8" x2="12.01" y2="8" />
                    </svg>
                    <span>GSTIN entered: PAN Number and Registered Address are now required.</span>
                  </div>
                )}
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="pan-input">
                  <span>PAN Number</span>
                  {hasGstin ? (
                    <span className="required-badge">Required</span>
                  ) : (
                    <span className="optional-badge">Optional (10 chars)</span>
                  )}
                </label>
                <div className="input-wrapper">
                  <input
                    id="pan-input"
                    name="pan_number"
                    type="text"
                    maxLength={10}
                    placeholder="e.g. ABCDE1234F"
                    className={`form-input no-icon ${fieldErrors.pan_number ? 'input-error' : ''}`}
                    value={formData.pan_number}
                    onChange={handleChange}
                    disabled={isSubmitting}
                    style={{ textTransform: 'uppercase' }}
                  />
                </div>
                {fieldErrors.pan_number && (
                  <div style={{ color: 'var(--rose-600)', fontSize: '0.8rem', marginTop: 4, fontWeight: 500 }}>
                    {fieldErrors.pan_number}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Section 3: Registered Office Address */}
          <div className="form-section">
            <div className="section-header">
              <span className="section-badge-icon">3</span>
              <div>
                <h2 className="section-title">Registered Office Address</h2>
                <span className="section-description">
                  {hasGstin
                    ? 'Location details for invoice and dispatch records (Required when GSTIN is entered)'
                    : 'Optional location details for invoice and dispatch records'}
                </span>
              </div>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="address-1">
                <span>Address Line 1</span>
                {hasGstin ? (
                  <span className="required-badge">Required</span>
                ) : (
                  <span className="optional-badge">Optional</span>
                )}
              </label>
              <input
                id="address-1"
                name="address_line1"
                type="text"
                maxLength={255}
                placeholder="Door / Building No, Street Name"
                className={`form-input no-icon ${fieldErrors.address_line1 ? 'input-error' : ''}`}
                value={formData.address_line1}
                onChange={handleChange}
                disabled={isSubmitting}
              />
              {fieldErrors.address_line1 && (
                <div style={{ color: 'var(--rose-600)', fontSize: '0.8rem', marginTop: 4, fontWeight: 500 }}>
                  {fieldErrors.address_line1}
                </div>
              )}
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="address-2">
                <span>Address Line 2</span>
                {hasGstin ? (
                  <span className="required-badge">Required</span>
                ) : (
                  <span className="optional-badge">Optional</span>
                )}
              </label>
              <input
                id="address-2"
                name="address_line2"
                type="text"
                maxLength={255}
                placeholder="Area, Landmark, Industrial Zone"
                className={`form-input no-icon ${fieldErrors.address_line2 ? 'input-error' : ''}`}
                value={formData.address_line2}
                onChange={handleChange}
                disabled={isSubmitting}
              />
              {fieldErrors.address_line2 && (
                <div style={{ color: 'var(--rose-600)', fontSize: '0.8rem', marginTop: 4, fontWeight: 500 }}>
                  {fieldErrors.address_line2}
                </div>
              )}
            </div>

            <div className="form-grid-2">
              <div className="form-group">
                <label className="form-label" htmlFor="city-input">
                  <span>City</span>
                  {hasGstin ? (
                    <span className="required-badge">Required</span>
                  ) : (
                    <span className="optional-badge">Optional</span>
                  )}
                </label>
                <input
                  id="city-input"
                  name="city"
                  type="text"
                  maxLength={100}
                  placeholder="e.g. Coimbatore"
                  className={`form-input no-icon ${fieldErrors.city ? 'input-error' : ''}`}
                  value={formData.city}
                  onChange={handleChange}
                  disabled={isSubmitting}
                />
                {fieldErrors.city && (
                  <div style={{ color: 'var(--rose-600)', fontSize: '0.8rem', marginTop: 4, fontWeight: 500 }}>
                    {fieldErrors.city}
                  </div>
                )}
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="district-input">
                  <span>District</span>
                  {hasGstin ? (
                    <span className="required-badge">Required</span>
                  ) : (
                    <span className="optional-badge">Optional</span>
                  )}
                </label>
                <input
                  id="district-input"
                  name="district"
                  type="text"
                  maxLength={100}
                  placeholder="e.g. Coimbatore"
                  className={`form-input no-icon ${fieldErrors.district ? 'input-error' : ''}`}
                  value={formData.district}
                  onChange={handleChange}
                  disabled={isSubmitting}
                />
                {fieldErrors.district && (
                  <div style={{ color: 'var(--rose-600)', fontSize: '0.8rem', marginTop: 4, fontWeight: 500 }}>
                    {fieldErrors.district}
                  </div>
                )}
              </div>
            </div>

            <div className="form-grid-2">
              <div className="form-group">
                <label className="form-label" htmlFor="state-input">
                  <span>State</span>
                  {hasGstin ? (
                    <span className="required-badge">Required</span>
                  ) : (
                    <span className="optional-badge">Optional</span>
                  )}
                </label>
                <input
                  id="state-input"
                  name="state"
                  type="text"
                  maxLength={100}
                  placeholder="e.g. Tamil Nadu"
                  className={`form-input no-icon ${fieldErrors.state ? 'input-error' : ''}`}
                  value={formData.state}
                  onChange={handleChange}
                  disabled={isSubmitting}
                />
                {fieldErrors.state && (
                  <div style={{ color: 'var(--rose-600)', fontSize: '0.8rem', marginTop: 4, fontWeight: 500 }}>
                    {fieldErrors.state}
                  </div>
                )}
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="pincode-input">
                  <span>Pincode</span>
                  {hasGstin ? (
                    <span className="required-badge">Required (6 digits)</span>
                  ) : (
                    <span className="optional-badge">Optional (6 digits)</span>
                  )}
                </label>
                <input
                  id="pincode-input"
                  name="pincode"
                  type="text"
                  maxLength={6}
                  placeholder="e.g. 641001"
                  className={`form-input no-icon ${fieldErrors.pincode ? 'input-error' : ''}`}
                  value={formData.pincode}
                  onChange={handleChange}
                  disabled={isSubmitting}
                />
                {fieldErrors.pincode && (
                  <div style={{ color: 'var(--rose-600)', fontSize: '0.8rem', marginTop: 4, fontWeight: 500 }}>
                    {fieldErrors.pincode}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Form Actions */}
          <div style={{ marginTop: 24 }}>
            <button
              id="register-submit-button"
              type="submit"
              className="btn-primary"
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <>
                  <div className="spinner" />
                  <span>Creating Company Account...</span>
                </>
              ) : (
                <>
                  <span>Complete Registration</span>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                </>
              )}
            </button>
          </div>
        </form>

        {/* Footer Link to Login */}
        <div className="auth-footer">
          Already registered?{' '}
          <Link href="/login" className="auth-link">
            Sign In to Account
          </Link>
        </div>
      </div>

      <footer className="app-footer">
        © 2026 Landmark Associates · Centering Materials · Secure System
      </footer>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <div className="register-container">
          <div className="glass-card" style={{ textAlign: 'center', padding: '60px 20px' }}>
            <div className="spinner spinner-primary" style={{ margin: '0 auto 16px' }} />
            <div style={{ color: 'var(--slate-500)', fontSize: '0.9rem' }}>Loading Registration Form...</div>
          </div>
        </div>
      }
    >
      <RegisterForm />
    </Suspense>
  );
}

