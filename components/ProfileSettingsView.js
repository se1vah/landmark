'use client';

import { useState, useEffect } from 'react';
import ToastNotification from '@/components/ToastNotification';
import ImageAttachmentField from '@/components/ImageAttachmentField';
import CompanyLogo from '@/components/CompanyLogo';
import { setCachedCompanyLogo } from '@/lib/imageUpload';

export default function ProfileSettingsView({
  initialUserType = 'company',
  initialUserId = null,
  initialData = null,
}) {
  const [userType, setUserType] = useState(initialUserType);
  const [loading, setLoading] = useState(!initialData);
  const [notification, setNotification] = useState(null); // { type: 'success' | 'error' | 'info', message: string }
  const [serverError, setServerError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  // =========================================================================
  // 1. STAFF / USER LOGIN STATE
  // =========================================================================
  const [userData, setUserData] = useState(() => {
    if (initialUserType === 'staff' && initialData) {
      return {
        id: initialData.id || initialUserId,
        name: initialData.name || '',
        contact: initialData.contact || '',
        email: initialData.email || '',
        role_type_name: initialData.role_type_name || 'Staff',
        status: initialData.status || 'Active',
        company_name: initialData.company_name || '',
      };
    }
    return {
      id: initialUserId,
      name: '',
      contact: '',
      email: '',
      role_type_name: '',
      status: 'Active',
      company_name: '',
    };
  });

  const [passwordForm, setPasswordForm] = useState({
    newPassword: '',
    confirmPassword: '',
  });
  const [passwordErrors, setPasswordErrors] = useState({});
  const [passwordSubmitting, setPasswordSubmitting] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // =========================================================================
  // 2. COMPANY LOGIN STATE
  // =========================================================================
  const [companyForm, setCompanyForm] = useState(() => {
    if (initialUserType === 'company' && initialData) {
      return {
        company_name: initialData.company_name || '',
        company_logo: initialData.company_logo || '',
        phone: initialData.phone || '',
        email: initialData.email || '',
        gstin: initialData.gstin || '',
        pan_number: initialData.pan_number || '',
        address_line1: initialData.address_line1 || '',
        address_line2: initialData.address_line2 || '',
        city: initialData.city || '',
        district: initialData.district || '',
        state: initialData.state || '',
        pincode: initialData.pincode || '',
        password: '',
        confirmPassword: '',
      };
    }
    return {
      company_name: '',
      company_logo: '',
      phone: '',
      email: '',
      gstin: '',
      pan_number: '',
      address_line1: '',
      address_line2: '',
      city: '',
      district: '',
      state: '',
      pincode: '',
      password: '',
      confirmPassword: '',
    };
  });

  const [lastSavedData, setLastSavedData] = useState(() => {
    if (initialUserType === 'company' && initialData) {
      return {
        company_name: initialData.company_name || '',
        company_logo: initialData.company_logo || '',
        phone: initialData.phone || '',
        email: initialData.email || '',
        gstin: initialData.gstin || '',
        pan_number: initialData.pan_number || '',
        address_line1: initialData.address_line1 || '',
        address_line2: initialData.address_line2 || '',
        city: initialData.city || '',
        district: initialData.district || '',
        state: initialData.state || '',
        pincode: initialData.pincode || '',
        password: '',
        confirmPassword: '',
      };
    }
    return null;
  });

  const [companyErrors, setCompanyErrors] = useState({});
  const [companySubmitting, setCompanySubmitting] = useState(false);
  const [showCompanyPassword, setShowCompanyPassword] = useState(false);
  const [showCompanyConfirmPassword, setShowCompanyConfirmPassword] = useState(false);

  // Dynamic GSTIN flag: PAN and address fields become required if GSTIN is present
  const hasGstin = Boolean(companyForm.gstin && companyForm.gstin.trim().length > 0);

  // Helper to show transient toasts
  const showToast = (message, type = 'success') => {
    setNotification({ type, message });
    setTimeout(() => {
      setNotification((curr) => (curr?.message === message ? null : curr));
    }, 4500);
  };

  // =========================================================================
  // DATA FETCHING: Load Profile from Backend
  // =========================================================================
  useEffect(() => {
    let isMounted = true;

    async function loadProfile() {
      try {
        if (!initialData) {
          setLoading(true);
        }
        setServerError('');

        // Step 1: Verify current session & type via /api/auth/me
        const authRes = await fetch('/api/auth/me');
        const authData = await authRes.json();

        if (!authRes.ok || !authData.success) {
          if (isMounted) {
            setServerError(authData.message || 'Failed to authenticate current session.');
            setLoading(false);
          }
          return;
        }

        const resolvedType = authData.type === 'staff' ? 'staff' : 'company';
        if (isMounted) setUserType(resolvedType);

        if (resolvedType === 'staff') {
          // Requirement 1: Fetch user details using the Users API
          const targetUserId = authData.user?.id || initialUserId || 'me';
          const userRes = await fetch(`/api/users/${targetUserId}`);
          const userResData = await userRes.json();

          if (isMounted) {
            if (userResData.success && userResData.user) {
              setUserData({
                id: userResData.user.id,
                name: userResData.user.name || '',
                contact: userResData.user.contact || '',
                email: userResData.user.email || '',
                role_type_name: userResData.user.role_type_name || authData.user?.role || 'Staff',
                status: userResData.user.status || 'Active',
                company_name: authData.company?.company_name || '',
              });
            } else {
              // Fallback to auth data if single lookup had issue
              setUserData({
                id: authData.user.id,
                name: authData.user.name || '',
                contact: authData.user.contact || '',
                email: authData.user.email || '',
                role_type_name: authData.user.role_type_name || authData.user.role || 'Staff',
                status: authData.user.status || 'Active',
                company_name: authData.company?.company_name || '',
              });
            }
          }
        } else {
          // Requirement 2: Fetch company details using the Company API
          const compRes = await fetch('/api/company');
          const compData = await compRes.json();

          if (isMounted) {
            if (compData.success && compData.company) {
              const comp = compData.company;
              const formattedComp = {
                company_name: comp.company_name || '',
                company_logo: comp.company_logo || '',
                phone: comp.phone || '',
                email: comp.email || '',
                gstin: comp.gstin || '',
                pan_number: comp.pan_number || '',
                address_line1: comp.address_line1 || '',
                address_line2: comp.address_line2 || '',
                city: comp.city || '',
                district: comp.district || '',
                state: comp.state || '',
                pincode: comp.pincode || '',
                password: '',
                confirmPassword: '',
              };
              setCompanyForm(formattedComp);
              setLastSavedData(formattedComp);
              setCachedCompanyLogo(formattedComp.company_logo, { broadcast: true });
            } else {
              setServerError(compData.message || 'Failed to load company details.');
            }
          }
        }
      } catch (err) {
        console.error('Profile loading error:', err);
        if (isMounted) setServerError('An unexpected network error occurred while loading profile details.');
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    loadProfile();

    return () => {
      isMounted = false;
    };
  }, [initialUserId]);

  // =========================================================================
  // HANDLERS FOR STAFF / USER LOGIN
  // =========================================================================
  const validatePasswordForm = () => {
    const errors = {};
    if (!passwordForm.newPassword) {
      errors.newPassword = 'New password is required.';
    } else if (passwordForm.newPassword.length < 6) {
      errors.newPassword = 'New password must be at least 6 characters.';
    }

    if (!passwordForm.confirmPassword) {
      errors.confirmPassword = 'Confirm new password is required.';
    } else if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      errors.confirmPassword = 'Passwords do not match.';
    }

    setPasswordErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleUpdatePassword = async (e) => {
    e.preventDefault();
    setServerError('');
    setSuccessMessage('');

    if (!validatePasswordForm()) {
      showToast('Please fix the password validation errors below.', 'error');
      return;
    }

    setPasswordSubmitting(true);
    try {
      const targetUserId = userData.id || 'me';
      const res = await fetch(`/api/users/${targetUserId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: passwordForm.newPassword,
          confirmPassword: passwordForm.confirmPassword,
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setSuccessMessage('Password updated successfully! You can now use your new password for your next login.');
        showToast('Password updated successfully!', 'success');
        setPasswordForm({ newPassword: '', confirmPassword: '' });
        setPasswordErrors({});
      } else {
        setServerError(data.message || 'Failed to update password.');
        showToast(data.message || 'Failed to update password.', 'error');
      }
    } catch (err) {
      console.error('Update password error:', err);
      setServerError('A network error occurred while updating password. Please try again.');
      showToast('Network error while updating password.', 'error');
    } finally {
      setPasswordSubmitting(false);
    }
  };

  // =========================================================================
  // HANDLERS FOR COMPANY LOGIN
  // =========================================================================
  const handleCompanyChange = (e) => {
    let { name, value } = e.target;
    if (name === 'gstin' || name === 'pan_number') {
      value = value.toUpperCase();
    }
    setCompanyForm((prev) => ({ ...prev, [name]: value }));

    // Dynamic field error cleanup when GSTIN changes
    if (name === 'gstin') {
      if (!value.trim()) {
        setCompanyErrors((prev) => {
          const next = { ...prev };
          delete next.gstin;
          ['pan_number', 'address_line1', 'address_line2', 'city', 'district', 'state', 'pincode'].forEach((f) => {
            if (!companyForm[f] || !companyForm[f].trim()) {
              delete next[f];
            }
          });
          return next;
        });
      } else if (companyErrors.gstin) {
        setCompanyErrors((prev) => ({ ...prev, gstin: null }));
      }
    } else if (companyErrors[name]) {
      setCompanyErrors((prev) => ({ ...prev, [name]: null }));
    }

    if (serverError) setServerError('');
  };

  const validateCompanyForm = () => {
    const errors = {};

    // Company Name
    if (!companyForm.company_name.trim()) {
      errors.company_name = 'Company Name is required.';
    } else if (companyForm.company_name.trim().length > 100) {
      errors.company_name = 'Company Name cannot exceed 100 characters.';
    }

    // Phone (10 digits)
    const phoneDigits = companyForm.phone.trim().replace(/\D/g, '');
    if (!companyForm.phone.trim()) {
      errors.phone = 'Phone number is required.';
    } else if (phoneDigits.length !== 10) {
      errors.phone = 'Phone number must be exactly 10 digits.';
    }

    // Email
    if (!companyForm.email.trim()) {
      errors.email = 'Email address is required.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(companyForm.email.trim())) {
      errors.email = 'Please enter a valid email address.';
    } else if (companyForm.email.trim().length > 150) {
      errors.email = 'Email cannot exceed 150 characters.';
    }

    // GSTIN (Optional, max 15)
    if (companyForm.gstin.trim() && companyForm.gstin.trim().length > 15) {
      errors.gstin = 'GSTIN cannot exceed 15 characters.';
    }

    // Dynamic checks if GSTIN is present
    if (hasGstin) {
      if (!companyForm.pan_number.trim()) {
        errors.pan_number = 'PAN Number is required when GSTIN is provided.';
      } else if (companyForm.pan_number.trim().length > 10) {
        errors.pan_number = 'PAN Number cannot exceed 10 characters.';
      }

      if (!companyForm.address_line1.trim()) {
        errors.address_line1 = 'Address Line 1 is required when GSTIN is provided.';
      } else if (companyForm.address_line1.trim().length > 255) {
        errors.address_line1 = 'Address Line 1 cannot exceed 255 characters.';
      }

      if (!companyForm.address_line2.trim()) {
        errors.address_line2 = 'Address Line 2 is required when GSTIN is provided.';
      } else if (companyForm.address_line2.trim().length > 255) {
        errors.address_line2 = 'Address Line 2 cannot exceed 255 characters.';
      }

      if (!companyForm.city.trim()) {
        errors.city = 'City is required when GSTIN is provided.';
      } else if (companyForm.city.trim().length > 100) {
        errors.city = 'City cannot exceed 100 characters.';
      }

      if (!companyForm.district.trim()) {
        errors.district = 'District is required when GSTIN is provided.';
      } else if (companyForm.district.trim().length > 100) {
        errors.district = 'District cannot exceed 100 characters.';
      }

      if (!companyForm.state.trim()) {
        errors.state = 'State is required when GSTIN is provided.';
      } else if (companyForm.state.trim().length > 100) {
        errors.state = 'State cannot exceed 100 characters.';
      }

      if (!companyForm.pincode.trim()) {
        errors.pincode = 'Pincode is required when GSTIN is provided.';
      } else if (!/^\d{6}$/.test(companyForm.pincode.trim())) {
        errors.pincode = 'Pincode must be exactly 6 digits.';
      }
    } else {
      if (companyForm.pan_number.trim() && companyForm.pan_number.trim().length > 10) {
        errors.pan_number = 'PAN Number cannot exceed 10 characters.';
      }
      if (companyForm.pincode.trim() && !/^\d{6}$/.test(companyForm.pincode.trim())) {
        errors.pincode = 'Pincode must be exactly 6 digits.';
      }
    }

    // Optional Password fields
    if (companyForm.password) {
      if (companyForm.password.length < 6) {
        errors.password = 'New password must be at least 6 characters.';
      }
      if (companyForm.password !== companyForm.confirmPassword) {
        errors.confirmPassword = 'Passwords do not match.';
      }
    }

    setCompanyErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleCompanySave = async (e) => {
    e.preventDefault();
    setServerError('');
    setSuccessMessage('');

    if (!validateCompanyForm()) {
      showToast('Please check the form for validation errors.', 'error');
      window.scrollTo({ top: 120, behavior: 'smooth' });
      return;
    }

    setCompanySubmitting(true);
    try {
      const res = await fetch('/api/company', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(companyForm),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        const comp = data.company || companyForm;
        const freshSaved = {
          company_name: comp.company_name || companyForm.company_name,
          company_logo: comp.company_logo !== undefined ? (comp.company_logo || '') : companyForm.company_logo,
          phone: comp.phone || companyForm.phone,
          email: comp.email || companyForm.email,
          gstin: comp.gstin || companyForm.gstin,
          pan_number: comp.pan_number || companyForm.pan_number,
          address_line1: comp.address_line1 || companyForm.address_line1,
          address_line2: comp.address_line2 || companyForm.address_line2,
          city: comp.city || companyForm.city,
          district: comp.district || companyForm.district,
          state: comp.state || companyForm.state,
          pincode: comp.pincode || companyForm.pincode,
          password: '',
          confirmPassword: '',
        };

        setCompanyForm(freshSaved);
        setLastSavedData(freshSaved);
        setCompanyErrors({});
        setSuccessMessage('Company profile details saved successfully to the backend.');
        showToast('Company profile details saved successfully!', 'success');

        // Update centralized cache & broadcast live logo update across app
        setCachedCompanyLogo(freshSaved.company_logo, { broadcast: true });
        if (typeof window !== 'undefined' && freshSaved.company_name) {
          localStorage.setItem('company_name', freshSaved.company_name);
        }
      } else {
        setServerError(data.message || 'Failed to update company details.');
        showToast(data.message || 'Failed to update company details.', 'error');
      }
    } catch (err) {
      console.error('Company save error:', err);
      setServerError('A network error occurred while saving company details.');
      showToast('Network error while saving company details.', 'error');
    } finally {
      setCompanySubmitting(false);
    }
  };

  const handleCompanyReset = () => {
    if (lastSavedData) {
      setCompanyForm({ ...lastSavedData, password: '', confirmPassword: '' });
      setCompanyErrors({});
      setServerError('');
      setSuccessMessage('');
      showToast('Company details restored to last saved state.', 'info');
    }
  };

  // =========================================================================
  // RENDER: Loading Spinner
  // =========================================================================
  if (loading) {
    return (
      <div className="profile-loading-container" style={{ minHeight: '50vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14 }}>
        <div className="spinner spinner-primary" style={{ width: 40, height: 40, borderWidth: 3.5 }} />
        <span style={{ color: 'var(--slate-500)', fontSize: '0.95rem', fontWeight: 500 }}>
          Loading profile settings...
        </span>
      </div>
    );
  }

  // =========================================================================
  // RENDER: Main Component
  // =========================================================================
  return (
    <div className="profile-settings-page">
      {/* Toast Notification */}
      <ToastNotification notification={notification} onClose={() => setNotification(null)} />

      {/* Hero Header Card */}
      <div className="profile-header-banner">
        <div className="profile-header-info">
          <div className="profile-avatar-box">
            {userType === 'staff' ? (
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
            ) : (
              <CompanyLogo
                logo={companyForm.company_logo}
                companyName={companyForm.company_name}
                style={{ width: '100%', height: '100%', objectFit: 'contain', borderRadius: 'inherit' }}
                fallback={
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="2" y="7" width="20" height="14" rx="2" ry="2" />
                    <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
                  </svg>
                }
              />
            )}
          </div>
          <div>
            <div className="profile-role-badge">
              <span className="profile-role-dot" />
              {userType === 'staff' ? (
                <span>{userData.role_type_name || 'Staff User'}</span>
              ) : (
                <span>Company Account</span>
              )}
            </div>
            <h1 className="profile-main-title">
              {userType === 'staff' ? 'User Profile Settings' : 'Company Profile Settings'}
            </h1>
            <p className="profile-main-subtitle">
              {userType === 'staff'
                ? `Account credentials and security controls for ${userData.name || 'Staff'}`
                : `Official company profile, GSTIN & tax identification, and registered office address`}
            </p>
          </div>
        </div>

        {/* Status Pill on Header */}
        <div className="profile-status-wrap">
          <div className="profile-status-badge">
            <span className="status-indicator-dot" />
            <span>Active Account</span>
          </div>
        </div>
      </div>

      {/* Global Alerts */}
      {serverError && (
        <div className="alert-box alert-error" role="alert" style={{ marginBottom: 20 }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <div style={{ flex: 1, fontWeight: 600 }}>{serverError}</div>
          <button
            type="button"
            onClick={() => setServerError('')}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', padding: 2 }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      )}

      {successMessage && (
        <div className="alert-box alert-success" role="alert" style={{ marginBottom: 20 }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
            <polyline points="22 4 12 14.01 9 11.01" />
          </svg>
          <div style={{ flex: 1, fontWeight: 600 }}>{successMessage}</div>
          <button
            type="button"
            onClick={() => setSuccessMessage('')}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', padding: 2 }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 1. USER LOGIN VIEW (STAFF)                                            */}
      {/* ===================================================================== */}
      {userType === 'staff' ? (
        <div className="profile-staff-layout">
          {/* Read-Only User Information Section */}
          <div className="profile-card">
            <div className="profile-card-header">
              <div className="profile-card-icon">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <h2 className="profile-card-title">User Account Details</h2>
                  <span className="profile-readonly-badge">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </svg>
                    <span>Read-Only</span>
                  </span>
                </div>
                <p className="profile-card-subtitle">
                  Your identity and role are managed by your company administrator.
                </p>
              </div>
            </div>

            <div className="profile-card-body">
              <div className="profile-grid-2">
                {/* Field 1: Full Name */}
                <div className="form-group">
                  <label className="form-label" htmlFor="user-fullname">
                    <span>Full Name</span>
                    <span className="readonly-indicator">Locked</span>
                  </label>
                  <div className="input-wrapper">
                    <span className="input-icon">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                        <circle cx="12" cy="7" r="4" />
                      </svg>
                    </span>
                    <input
                      id="user-fullname"
                      type="text"
                      className="form-input profile-readonly-input"
                      value={userData.name}
                      readOnly
                      tabIndex={-1}
                      title="Full name is configured by company administrator"
                    />
                    <span className="readonly-lock-icon" title="Field is read-only">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                    </span>
                  </div>
                </div>

                {/* Field 2: Contact Number */}
                <div className="form-group">
                  <label className="form-label" htmlFor="user-contact">
                    <span>Contact Number</span>
                    <span className="readonly-indicator">Locked</span>
                  </label>
                  <div className="input-wrapper">
                    <span className="input-icon">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                      </svg>
                    </span>
                    <input
                      id="user-contact"
                      type="text"
                      className="form-input profile-readonly-input"
                      value={userData.contact}
                      readOnly
                      tabIndex={-1}
                      title="Contact number is configured by company administrator"
                    />
                    <span className="readonly-lock-icon" title="Field is read-only">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                    </span>
                  </div>
                </div>

                {/* Field 3: Email Address */}
                <div className="form-group">
                  <label className="form-label" htmlFor="user-email">
                    <span>Email Address</span>
                    <span className="readonly-indicator">Locked</span>
                  </label>
                  <div className="input-wrapper">
                    <span className="input-icon">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect width="20" height="16" x="2" y="4" rx="2" />
                        <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                      </svg>
                    </span>
                    <input
                      id="user-email"
                      type="email"
                      className="form-input profile-readonly-input"
                      value={userData.email}
                      readOnly
                      tabIndex={-1}
                      title="Email address is configured by company administrator"
                    />
                    <span className="readonly-lock-icon" title="Field is read-only">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                    </span>
                  </div>
                </div>

                {/* Field 4: User Role Type */}
                <div className="form-group">
                  <label className="form-label" htmlFor="user-role">
                    <span>User Role Type</span>
                    <span className="readonly-indicator">Locked</span>
                  </label>
                  <div className="input-wrapper">
                    <span className="input-icon">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                      </svg>
                    </span>
                    <input
                      id="user-role"
                      type="text"
                      className="form-input profile-readonly-input"
                      value={userData.role_type_name || 'Staff User'}
                      readOnly
                      tabIndex={-1}
                      title="Role type is assigned by company administrator"
                    />
                    <span className="readonly-lock-icon" title="Field is read-only">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                    </span>
                  </div>
                </div>
              </div>

              {/* Extra Info Banner */}
              <div className="profile-info-banner">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 2 }}>
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="16" x2="12" y2="12" />
                  <line x1="12" y1="8" x2="12.01" y2="8" />
                </svg>
                <div style={{ fontSize: '0.82rem', color: 'var(--slate-600)', lineHeight: 1.5 }}>
                  Need to change your name, phone number, email address, or assigned role? Please get in touch with your company administrator.
                </div>
              </div>
            </div>
          </div>

          {/* Editable Password Update Section */}
          <div className="profile-card profile-security-card">
            <div className="profile-card-header">
              <div className="profile-card-icon security-icon">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
              </div>
              <div style={{ flex: 1 }}>
                <h2 className="profile-card-title">Update Your Password</h2>
                <p className="profile-card-subtitle">
                  Choose a secure password with at least 6 characters.
                </p>
              </div>
            </div>

            <form onSubmit={handleUpdatePassword} noValidate>
              <div className="profile-card-body">
                <div className="profile-grid-2">
                  {/* Field: New Password */}
                  <div className="form-group">
                    <label className="form-label" htmlFor="new-password">
                      <span>New Password</span>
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
                        id="new-password"
                        name="newPassword"
                        type={showNewPassword ? 'text' : 'password'}
                        placeholder="Enter new password (min. 6 chars)"
                        className={`form-input ${passwordErrors.newPassword ? 'input-error' : ''}`}
                        style={{ paddingRight: 42 }}
                        value={passwordForm.newPassword}
                        onChange={(e) => {
                          setPasswordForm({ ...passwordForm, newPassword: e.target.value });
                          if (passwordErrors.newPassword) {
                            setPasswordErrors({ ...passwordErrors, newPassword: null });
                          }
                        }}
                        disabled={passwordSubmitting}
                      />
                      <button
                        type="button"
                        className="toggle-password-btn"
                        onClick={() => setShowNewPassword(!showNewPassword)}
                        tabIndex={-1}
                        title={showNewPassword ? 'Hide password' : 'Show password'}
                      >
                        {showNewPassword ? (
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
                    {passwordErrors.newPassword && (
                      <div className="field-error-text">{passwordErrors.newPassword}</div>
                    )}
                  </div>

                  {/* Field: Confirm New Password */}
                  <div className="form-group">
                    <label className="form-label" htmlFor="confirm-new-password">
                      <span>Confirm New Password</span>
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
                        id="confirm-new-password"
                        name="confirmPassword"
                        type={showConfirmPassword ? 'text' : 'password'}
                        placeholder="Re-enter new password"
                        className={`form-input ${passwordErrors.confirmPassword ? 'input-error' : ''}`}
                        style={{ paddingRight: 42 }}
                        value={passwordForm.confirmPassword}
                        onChange={(e) => {
                          setPasswordForm({ ...passwordForm, confirmPassword: e.target.value });
                          if (passwordErrors.confirmPassword) {
                            setPasswordErrors({ ...passwordErrors, confirmPassword: null });
                          }
                        }}
                        disabled={passwordSubmitting}
                      />
                      <button
                        type="button"
                        className="toggle-password-btn"
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                        tabIndex={-1}
                        title={showConfirmPassword ? 'Hide password' : 'Show password'}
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
                    {passwordErrors.confirmPassword && (
                      <div className="field-error-text">{passwordErrors.confirmPassword}</div>
                    )}
                  </div>
                </div>
              </div>

              {/* Action Button: Update Password */}
              <div className="profile-card-footer">
                <button
                  type="submit"
                  id="update-password-btn"
                  className="btn-primary"
                  style={{ width: 'auto', padding: '0 28px' }}
                  disabled={passwordSubmitting}
                >
                  {passwordSubmitting ? (
                    <>
                      <div className="spinner" style={{ width: 16, height: 16 }} />
                      <span>Updating Password...</span>
                    </>
                  ) : (
                    <>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                      </svg>
                      <span>Update Password</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : (
        /* ===================================================================== */
        /* 2. COMPANY LOGIN VIEW                                                 */
        /* ===================================================================== */
        <form onSubmit={handleCompanySave} noValidate>
          {/* Section 1: Core Company Credentials */}
          <div className="profile-card">
            <div className="profile-card-header">
              <div className="profile-card-icon">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="2" y="7" width="20" height="14" rx="2" ry="2" />
                  <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
                </svg>
              </div>
              <div>
                <h2 className="profile-card-title">1. Company Identity & Contact Details</h2>
                <p className="profile-card-subtitle">
                  Primary business details used for identification, login, and communication
                </p>
              </div>
            </div>

            <div className="profile-card-body">
              {/* Company Name */}
              <div className="form-group">
                <label className="form-label" htmlFor="company-name-input">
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
                    id="company-name-input"
                    name="company_name"
                    type="text"
                    maxLength={100}
                    placeholder="e.g., India Infra Developers"
                    className={`form-input ${companyErrors.company_name ? 'input-error' : ''}`}
                    value={companyForm.company_name}
                    onChange={handleCompanyChange}
                    disabled={companySubmitting}
                  />
                </div>
                {companyErrors.company_name && (
                  <div className="field-error-text">{companyErrors.company_name}</div>
                )}
              </div>

              {/* Company Logo / Profile Image */}
              <ImageAttachmentField
                id="company-logo-input"
                label="Company Logo / Profile Image"
                badge="Optional"
                helperText="Supports PNG, JPG, JPEG, WEBP — automatically optimized for app header and invoices"
                value={companyForm.company_logo}
                onChange={(nextLogo) => setCompanyForm((prev) => ({ ...prev, company_logo: nextLogo }))}
                disabled={companySubmitting}
                maxDimension={512}
                previewType="logo"
              />

              {/* Phone & Email Row */}
              <div className="profile-grid-2">
                <div className="form-group">
                  <label className="form-label" htmlFor="company-phone-input">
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
                      id="company-phone-input"
                      name="phone"
                      type="tel"
                      maxLength={10}
                      placeholder="9876543210"
                      className={`form-input ${companyErrors.phone ? 'input-error' : ''}`}
                      value={companyForm.phone}
                      onChange={handleCompanyChange}
                      disabled={companySubmitting}
                    />
                  </div>
                  {companyErrors.phone && (
                    <div className="field-error-text">{companyErrors.phone}</div>
                  )}
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="company-email-input">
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
                      id="company-email-input"
                      name="email"
                      type="email"
                      maxLength={150}
                      placeholder="info@company.com"
                      className={`form-input ${companyErrors.email ? 'input-error' : ''}`}
                      value={companyForm.email}
                      onChange={handleCompanyChange}
                      disabled={companySubmitting}
                    />
                  </div>
                  {companyErrors.email && (
                    <div className="field-error-text">{companyErrors.email}</div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Section 2: Business & Tax Identification */}
          <div className="profile-card">
            <div className="profile-card-header">
              <div className="profile-card-icon tax-icon">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="2" y="5" width="20" height="14" rx="2" />
                  <line x1="2" y1="10" x2="22" y2="10" />
                </svg>
              </div>
              <div>
                <h2 className="profile-card-title">2. Business & Tax Identification</h2>
                <p className="profile-card-subtitle">
                  {hasGstin
                    ? 'GSTIN compliance enabled: PAN Number and Registered Address are required.'
                    : 'Tax identification details (GSTIN is optional)'}
                </p>
              </div>
            </div>

            <div className="profile-card-body">
              <div className="profile-grid-2">
                <div className="form-group">
                  <label className="form-label" htmlFor="company-gstin-input">
                    <span>GSTIN Number</span>
                    <span className="optional-badge">Optional (15 chars)</span>
                  </label>
                  <div className="input-wrapper">
                    <input
                      id="company-gstin-input"
                      name="gstin"
                      type="text"
                      maxLength={15}
                      placeholder="e.g. 33AAAAA0000A1Z5"
                      className={`form-input no-icon ${companyErrors.gstin ? 'input-error' : ''}`}
                      value={companyForm.gstin}
                      onChange={handleCompanyChange}
                      disabled={companySubmitting}
                      style={{ textTransform: 'uppercase' }}
                    />
                  </div>
                  {companyErrors.gstin && (
                    <div className="field-error-text">{companyErrors.gstin}</div>
                  )}
                  {hasGstin && !companyErrors.gstin && (
                    <div className="profile-dynamic-notice">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="10" />
                        <line x1="12" y1="16" x2="12" y2="12" />
                        <line x1="12" y1="8" x2="12.01" y2="8" />
                      </svg>
                      <span>GSTIN entered: PAN Number and Registered Address are now mandatory.</span>
                    </div>
                  )}
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="company-pan-input">
                    <span>PAN Number</span>
                    {hasGstin ? (
                      <span className="required-badge">Required</span>
                    ) : (
                      <span className="optional-badge">Optional (10 chars)</span>
                    )}
                  </label>
                  <div className="input-wrapper">
                    <input
                      id="company-pan-input"
                      name="pan_number"
                      type="text"
                      maxLength={10}
                      placeholder="e.g. ABCDE1234F"
                      className={`form-input no-icon ${companyErrors.pan_number ? 'input-error' : ''}`}
                      value={companyForm.pan_number}
                      onChange={handleCompanyChange}
                      disabled={companySubmitting}
                      style={{ textTransform: 'uppercase' }}
                    />
                  </div>
                  {companyErrors.pan_number && (
                    <div className="field-error-text">{companyErrors.pan_number}</div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Section 3: Registered Office Address */}
          <div className="profile-card">
            <div className="profile-card-header">
              <div className="profile-card-icon address-icon">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                  <circle cx="12" cy="10" r="3" />
                </svg>
              </div>
              <div>
                <h2 className="profile-card-title">3. Registered Office Address</h2>
                <p className="profile-card-subtitle">
                  {hasGstin
                    ? 'Official business location for invoicing, challans, and GST compliance (Required)'
                    : 'Official business location for invoice headers and dispatch records'}
                </p>
              </div>
            </div>

            <div className="profile-card-body">
              {/* Address Line 1 */}
              <div className="form-group">
                <label className="form-label" htmlFor="company-address1">
                  <span>Address Line 1</span>
                  {hasGstin ? (
                    <span className="required-badge">Required</span>
                  ) : (
                    <span className="optional-badge">Optional</span>
                  )}
                </label>
                <input
                  id="company-address1"
                  name="address_line1"
                  type="text"
                  maxLength={255}
                  placeholder="Building No, Street Name"
                  className={`form-input no-icon ${companyErrors.address_line1 ? 'input-error' : ''}`}
                  value={companyForm.address_line1}
                  onChange={handleCompanyChange}
                  disabled={companySubmitting}
                />
                {companyErrors.address_line1 && (
                  <div className="field-error-text">{companyErrors.address_line1}</div>
                )}
              </div>

              {/* Address Line 2 */}
              <div className="form-group">
                <label className="form-label" htmlFor="company-address2">
                  <span>Address Line 2</span>
                  {hasGstin ? (
                    <span className="required-badge">Required</span>
                  ) : (
                    <span className="optional-badge">Optional</span>
                  )}
                </label>
                <input
                  id="company-address2"
                  name="address_line2"
                  type="text"
                  maxLength={255}
                  placeholder="Area or Landmark Name"
                  className={`form-input no-icon ${companyErrors.address_line2 ? 'input-error' : ''}`}
                  value={companyForm.address_line2}
                  onChange={handleCompanyChange}
                  disabled={companySubmitting}
                />
                {companyErrors.address_line2 && (
                  <div className="field-error-text">{companyErrors.address_line2}</div>
                )}
              </div>

              {/* City and District */}
              <div className="profile-grid-2">
                <div className="form-group">
                  <label className="form-label" htmlFor="company-city">
                    <span>City</span>
                    {hasGstin ? (
                      <span className="required-badge">Required</span>
                    ) : (
                      <span className="optional-badge">Optional</span>
                    )}
                  </label>
                  <input
                    id="company-city"
                    name="city"
                    type="text"
                    maxLength={100}
                    placeholder="City or town"
                    className={`form-input no-icon ${companyErrors.city ? 'input-error' : ''}`}
                    value={companyForm.city}
                    onChange={handleCompanyChange}
                    disabled={companySubmitting}
                  />
                  {companyErrors.city && (
                    <div className="field-error-text">{companyErrors.city}</div>
                  )}
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="company-district">
                    <span>District</span>
                    {hasGstin ? (
                      <span className="required-badge">Required</span>
                    ) : (
                      <span className="optional-badge">Optional</span>
                    )}
                  </label>
                  <input
                    id="company-district"
                    name="district"
                    type="text"
                    maxLength={100}
                    placeholder="District"
                    className={`form-input no-icon ${companyErrors.district ? 'input-error' : ''}`}
                    value={companyForm.district}
                    onChange={handleCompanyChange}
                    disabled={companySubmitting}
                  />
                  {companyErrors.district && (
                    <div className="field-error-text">{companyErrors.district}</div>
                  )}
                </div>
              </div>

              {/* State and Pincode */}
              <div className="profile-grid-2">
                <div className="form-group">
                  <label className="form-label" htmlFor="company-state">
                    <span>State</span>
                    {hasGstin ? (
                      <span className="required-badge">Required</span>
                    ) : (
                      <span className="optional-badge">Optional</span>
                    )}
                  </label>
                  <input
                    id="company-state"
                    name="state"
                    type="text"
                    maxLength={100}
                    placeholder="State"
                    className={`form-input no-icon ${companyErrors.state ? 'input-error' : ''}`}
                    value={companyForm.state}
                    onChange={handleCompanyChange}
                    disabled={companySubmitting}
                  />
                  {companyErrors.state && (
                    <div className="field-error-text">{companyErrors.state}</div>
                  )}
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="company-pincode">
                    <span>Pincode</span>
                    {hasGstin ? (
                      <span className="required-badge">Required (6 digits)</span>
                    ) : (
                      <span className="optional-badge">Optional (6 digits)</span>
                    )}
                  </label>
                  <input
                    id="company-pincode"
                    name="pincode"
                    type="text"
                    maxLength={6}
                    placeholder="6 digits"
                    className={`form-input no-icon ${companyErrors.pincode ? 'input-error' : ''}`}
                    value={companyForm.pincode}
                    onChange={handleCompanyChange}
                    disabled={companySubmitting}
                  />
                  {companyErrors.pincode && (
                    <div className="field-error-text">{companyErrors.pincode}</div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Section 4: Optional Password Change */}
          <div className="profile-card">
            <div className="profile-card-header">
              <div className="profile-card-icon security-icon">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
              </div>
              <div>
                <h2 className="profile-card-title">4. Change Company Password (Optional)</h2>
                <p className="profile-card-subtitle">
                  Leave these fields blank if you want to keep your current password
                </p>
              </div>
            </div>

            <div className="profile-card-body">
              <div className="profile-grid-2">
                <div className="form-group">
                  <label className="form-label" htmlFor="company-new-password">
                    <span>New Password</span>
                    <span className="optional-badge">Optional (min. 6 chars)</span>
                  </label>
                  <div className="input-wrapper">
                    <span className="input-icon">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                    </span>
                    <input
                      id="company-new-password"
                      name="password"
                      type={showCompanyPassword ? 'text' : 'password'}
                      placeholder="Leave blank to keep current"
                      className={`form-input ${companyErrors.password ? 'input-error' : ''}`}
                      style={{ paddingRight: 42 }}
                      value={companyForm.password}
                      onChange={handleCompanyChange}
                      disabled={companySubmitting}
                    />
                    <button
                      type="button"
                      className="toggle-password-btn"
                      onClick={() => setShowCompanyPassword(!showCompanyPassword)}
                      tabIndex={-1}
                      title={showCompanyPassword ? 'Hide password' : 'Show password'}
                    >
                      {showCompanyPassword ? (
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
                  {companyErrors.password && (
                    <div className="field-error-text">{companyErrors.password}</div>
                  )}
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="company-confirm-password">
                    <span>Confirm New Password</span>
                    <span className="optional-badge">Optional</span>
                  </label>
                  <div className="input-wrapper">
                    <span className="input-icon">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                    </span>
                    <input
                      id="company-confirm-password"
                      name="confirmPassword"
                      type={showCompanyConfirmPassword ? 'text' : 'password'}
                      placeholder="Repeat new password"
                      className={`form-input ${companyErrors.confirmPassword ? 'input-error' : ''}`}
                      style={{ paddingRight: 42 }}
                      value={companyForm.confirmPassword}
                      onChange={handleCompanyChange}
                      disabled={companySubmitting}
                    />
                    <button
                      type="button"
                      className="toggle-password-btn"
                      onClick={() => setShowCompanyConfirmPassword(!showCompanyConfirmPassword)}
                      tabIndex={-1}
                      title={showCompanyConfirmPassword ? 'Hide password' : 'Show password'}
                    >
                      {showCompanyConfirmPassword ? (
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
                  {companyErrors.confirmPassword && (
                    <div className="field-error-text">{companyErrors.confirmPassword}</div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Action Buttons: Save and Reset */}
          <div className="profile-actions-bar">
            <button
              type="button"
              id="company-reset-btn"
              className="btn-secondary profile-btn-reset"
              onClick={handleCompanyReset}
              disabled={companySubmitting}
              title="Restore to last saved company data"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                <path d="M3 3v5h5" />
              </svg>
              <span>Reset</span>
            </button>

            <button
              type="submit"
              id="company-save-btn"
              className="btn-primary profile-btn-save"
              disabled={companySubmitting}
              title="Save company details to the backend"
            >
              {companySubmitting ? (
                <>
                  <div className="spinner" style={{ width: 16, height: 16 }} />
                  <span>Saving Changes...</span>
                </>
              ) : (
                <>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
                    <polyline points="17 21 17 13 7 13 7 21" />
                    <polyline points="7 3 7 8 15 8" />
                  </svg>
                  <span>Save</span>
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
