'use client';

import { useState, useEffect, useCallback } from 'react';
import ToastNotification from '@/components/ToastNotification';
import ImageAttachmentField from '@/components/ImageAttachmentField';

export default function MoreSettingsView() {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [notification, setNotification] = useState(null);
  const [errors, setErrors] = useState({});

  const [form, setForm] = useState({
    name_of_the_bank: '',
    account_name: '',
    account_no: '',
    ifc_code: '',
    qr_code: '',
    authorized_signature: '',
  });

  const showToast = useCallback((message, type = 'success') => {
    setNotification({ type, message });
    setTimeout(() => {
      setNotification((curr) => (curr?.message === message ? null : curr));
    }, 4500);
  }, []);

  const loadBankingDetails = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/company');
      const data = await res.json();
      if (res.ok && data.success && data.company) {
        const c = data.company;
        setForm({
          name_of_the_bank: c.name_of_the_bank || '',
          account_name: c.account_name || '',
          account_no: c.account_no || '',
          ifc_code: c.ifc_code || '',
          qr_code: c.qr_code || '',
          authorized_signature: c.authorized_signature || '',
        });
      } else {
        showToast(data.message || 'Failed to load company banking details.', 'error');
      }
    } catch (err) {
      console.error('Error loading banking details:', err);
      showToast('Network error while loading banking details.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadBankingDetails();
  }, [loadBankingDetails]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    const nextVal = name === 'ifc_code' ? value.toUpperCase() : value;
    setForm((prev) => ({ ...prev, [name]: nextVal }));
    if (errors[name]) {
      setErrors((prev) => ({ ...prev, [name]: undefined }));
    }
  };

  const validateForm = () => {
    const nextErrors = {};
    const bank = form.name_of_the_bank.trim();
    const accountName = form.account_name.trim();
    const accountNo = form.account_no.trim();
    const ifsc = form.ifc_code.trim().toUpperCase();
    const hasAnyBankField = Boolean(bank || accountName || accountNo || ifsc);
    const hasAnyImage = Boolean(form.qr_code || form.authorized_signature);

    if (hasAnyBankField || !hasAnyImage) {
      if (!bank) {
        nextErrors.name_of_the_bank = 'Bank name is required.';
      } else if (bank.length > 150) {
        nextErrors.name_of_the_bank = 'Bank name cannot exceed 150 characters.';
      }

      if (!accountName) {
        nextErrors.account_name = 'Account Name is required.';
      } else if (accountName.length > 255) {
        nextErrors.account_name = 'Account Name cannot exceed 255 characters.';
      }

      if (!accountNo) {
        nextErrors.account_no = 'Account Number is required.';
      } else if (accountNo.length > 50) {
        nextErrors.account_no = 'Account Number cannot exceed 50 characters.';
      } else if (!/^[A-Za-z0-9-]+$/.test(accountNo)) {
        nextErrors.account_no = 'Account Number can only contain letters, numbers, and hyphens.';
      }

      if (!ifsc) {
        nextErrors.ifc_code = 'IFSC Code is required.';
      } else if (ifsc.length > 20) {
        nextErrors.ifc_code = 'IFSC Code cannot exceed 20 characters.';
      } else if (!/^[A-Z0-9]+$/.test(ifsc)) {
        nextErrors.ifc_code = 'IFSC Code can only contain alphanumeric characters.';
      }
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!validateForm()) return;

    try {
      setSubmitting(true);
      const res = await fetch('/api/company', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name_of_the_bank: form.name_of_the_bank.trim(),
          account_name: form.account_name.trim(),
          account_no: form.account_no.trim(),
          ifc_code: form.ifc_code.trim().toUpperCase(),
          qr_code: form.qr_code || null,
          authorized_signature: form.authorized_signature || null,
        }),
      });
      const data = await res.json();

      if (res.ok && data.success) {
        if (data.company) {
          setForm({
            name_of_the_bank: data.company.name_of_the_bank || '',
            account_name: data.company.account_name || '',
            account_no: data.company.account_no || '',
            ifc_code: data.company.ifc_code || '',
            qr_code: data.company.qr_code || '',
            authorized_signature: data.company.authorized_signature || '',
          });
        }
        showToast(data.message || 'Banking details saved successfully.', 'success');
      } else {
        showToast(data.message || 'Failed to save banking details.', 'error');
      }
    } catch (err) {
      console.error('Save banking details error:', err);
      showToast('Network error while saving banking details.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="profile-settings-container">
      <ToastNotification notification={notification} onClose={() => setNotification(null)} />

      {/* Page Header Banner */}
      <div className="profile-header-card">
        <div className="profile-header-left">
          <div className="profile-avatar-circle">
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </div>
          <div>
            <div className="profile-role-badge">
              <span className="profile-role-dot" />
              <span>Company Configuration</span>
            </div>
            <h1 className="profile-main-title">More Settings</h1>
            <p className="profile-main-subtitle">
              Configure company banking information displayed on invoices and official documents
            </p>
          </div>
        </div>
      </div>

      {/* Banking Section Card */}
      <form onSubmit={handleSave} noValidate>
        <div className="profile-card">
          <div className="profile-card-header">
            <div className="profile-card-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="3" y1="22" x2="21" y2="22" />
                <line x1="6" y1="18" x2="6" y2="11" />
                <line x1="10" y1="18" x2="10" y2="11" />
                <line x1="14" y1="18" x2="14" y2="11" />
                <line x1="18" y1="18" x2="18" y2="11" />
                <polygon points="12 2 20 7 4 7" />
              </svg>
            </div>
            <div style={{ flex: 1 }}>
              <h2 className="profile-card-title">Banking Section</h2>
              <p className="profile-card-subtitle">
                Enter your company bank account details for customer payments and tax invoices
              </p>
            </div>
          </div>

          {loading ? (
            <div className="um-loading-state" style={{ minHeight: 200 }}>
              <div className="spinner spinner-primary" style={{ width: 26, height: 26 }} />
              <span>Loading banking details...</span>
            </div>
          ) : (
            <div className="profile-card-body">
              {/* 2 x 2 Grid: Bank | Account Name / Account Number | IFSC Code */}
              <div className="profile-grid-2">
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="bank-name-input">
                    <span>Bank</span>
                    <span className="required-badge">Required</span>
                  </label>
                  <input
                    id="bank-name-input"
                    name="name_of_the_bank"
                    type="text"
                    maxLength={150}
                    placeholder="e.g. State Bank of India"
                    className={`um-form-input no-icon ${errors.name_of_the_bank ? 'has-error' : ''}`}
                    value={form.name_of_the_bank}
                    onChange={handleChange}
                    disabled={submitting}
                  />
                  {errors.name_of_the_bank && (
                    <div className="field-error-text">{errors.name_of_the_bank}</div>
                  )}
                </div>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="account-name-input">
                    <span>Account Name</span>
                    <span className="required-badge">Required</span>
                  </label>
                  <input
                    id="account-name-input"
                    name="account_name"
                    type="text"
                    maxLength={255}
                    placeholder="e.g. LAND MARK ASSOCIATES"
                    className={`um-form-input no-icon ${errors.account_name ? 'has-error' : ''}`}
                    value={form.account_name}
                    onChange={handleChange}
                    disabled={submitting}
                  />
                  {errors.account_name && (
                    <div className="field-error-text">{errors.account_name}</div>
                  )}
                </div>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="account-no-input">
                    <span>Account Number</span>
                    <span className="required-badge">Required</span>
                  </label>
                  <input
                    id="account-no-input"
                    name="account_no"
                    type="text"
                    maxLength={50}
                    placeholder="e.g. 123456789012"
                    className={`um-form-input no-icon ${errors.account_no ? 'has-error' : ''}`}
                    value={form.account_no}
                    onChange={handleChange}
                    disabled={submitting}
                  />
                  {errors.account_no && (
                    <div className="field-error-text">{errors.account_no}</div>
                  )}
                </div>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="ifsc-code-input">
                    <span>IFSC Code</span>
                    <span className="required-badge">Required</span>
                  </label>
                  <input
                    id="ifsc-code-input"
                    name="ifc_code"
                    type="text"
                    maxLength={20}
                    placeholder="e.g. SBIN0001234"
                    className={`um-form-input no-icon ${errors.ifc_code ? 'has-error' : ''}`}
                    value={form.ifc_code}
                    onChange={handleChange}
                    disabled={submitting}
                  />
                  {errors.ifc_code && (
                    <div className="field-error-text">{errors.ifc_code}</div>
                  )}
                </div>
              </div>

              {/* QR Code Attachment Section */}
              <div className="more-settings-subsection">
                <div className="more-settings-subhead">
                  <h3 className="more-settings-subtitle">QR Code</h3>
                  <p className="more-settings-subdesc">
                    Upload your UPI / bank payment QR code to display in invoice payment sections
                  </p>
                </div>
                <ImageAttachmentField
                  id="qr-code-input"
                  label="Payment QR Code"
                  badge="Optional"
                  helperText="Supports PNG, JPG, JPEG, WEBP — kept sharp for scanning"
                  value={form.qr_code}
                  onChange={(nextQr) => setForm((prev) => ({ ...prev, qr_code: nextQr }))}
                  disabled={submitting}
                  maxDimension={800}
                  preserveSharpness={true}
                  previewType="qr"
                />
              </div>

              {/* Authorized Signature Attachment Section */}
              <div className="more-settings-subsection">
                <div className="more-settings-subhead">
                  <h3 className="more-settings-subtitle">Authorized Signature</h3>
                  <p className="more-settings-subdesc">
                    Upload the company authorized signatory image to appear on generated invoices
                  </p>
                </div>
                <ImageAttachmentField
                  id="authorized-signature-input"
                  label="Authorized Signature Image"
                  badge="Optional"
                  helperText="Supports PNG, JPG, JPEG, WEBP — transparent PNG recommended"
                  value={form.authorized_signature}
                  onChange={(nextSig) =>
                    setForm((prev) => ({ ...prev, authorized_signature: nextSig }))
                  }
                  disabled={submitting}
                  maxDimension={800}
                  preserveSharpness={true}
                  previewType="signature"
                />
              </div>

              {/* Save Button at Bottom of Banking & Attachment Sections */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  paddingTop: 18,
                  marginTop: 18,
                  borderTop: '1px solid #e2e8f0',
                }}
              >
                <button
                  type="submit"
                  id="banking-save-btn"
                  className="btn-primary profile-btn-save"
                  disabled={submitting}
                >
                  {submitting ? (
                    <>
                      <div className="spinner" style={{ width: 16, height: 16 }} />
                      <span>Saving...</span>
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
            </div>
          )}
        </div>
      </form>
    </div>
  );
}
