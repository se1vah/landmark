'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import SearchableStateSelect from '@/components/SearchableStateSelect';
import ToastNotification from '@/components/ToastNotification';
import {
  INDIAN_STATES,
  resolveIndianState,
  extractGstinStateCode,
  getStateByGstinCode,
  getGstinCodeByState,
  validateGstinStateCode,
} from '@/lib/gstinStateCodes';
import { formatFullAddress } from '@/lib/address';
import { usePermissions } from '@/components/PermissionContext';
import TablePaginationBar from '@/components/TablePaginationBar';

export default function VendorsPageView() {
  const { canCreate, canEdit, canDelete } = usePermissions();
  // ==========================================
  // STATE: VENDORS
  // ==========================================
  const [vendors, setVendors] = useState([]);
  const [vendorsLoading, setVendorsLoading] = useState(true);
  const [vendorsSearch, setVendorsSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [selectedVendor, setSelectedVendor] = useState(null);

  // ==========================================
  // STATE: NOTIFICATIONS / TOAST
  // ==========================================
  const [notification, setNotification] = useState(null); // { type: 'success' | 'error', message: string }

  const showToast = (message, type = 'success') => {
    setNotification({ type, message });
    setTimeout(() => {
      setNotification((curr) => (curr?.message === message ? null : curr));
    }, 4500);
  };

  // ==========================================
  // STATE: VENDOR MODALS
  // ==========================================
  const [isCreateVendorOpen, setIsCreateVendorOpen] = useState(false);
  const [isEditVendorOpen, setIsEditVendorOpen] = useState(false);
  const [isDeleteVendorOpen, setIsDeleteVendorOpen] = useState(false);
  const [isViewVendorOpen, setIsViewVendorOpen] = useState(false);
  const [activeVendor, setActiveVendor] = useState(null); // For edit/view/delete

  const initialVendorForm = {
    party_name: '',
    mobile: '',
    gst_registration_type: 'Unregistered',
    gst_number: '',
    pan_number: '',
    address_line1: '',
    address_line2: '',
    place: '',
    state: 'Tamil Nadu',
    pincode: '',
  };

  const [vendorForm, setVendorForm] = useState(initialVendorForm);
  const [vendorFormErrors, setVendorFormErrors] = useState({});
  const [vendorSubmitting, setVendorSubmitting] = useState(false);
  const [companyState, setCompanyState] = useState('');

  // Dynamic Vendor GSTIN change handler with auto state selection and validation
  const handleVendorGstinChange = (value) => {
    const upper = value.toUpperCase();
    let autoState = null;
    let newErrors = { ...vendorFormErrors };
    delete newErrors.gst_number;

    if (upper.length >= 2) {
      const code = extractGstinStateCode(upper);
      const matched = getStateByGstinCode(code);
      if (matched) {
        autoState = matched.name;
      } else {
        newErrors.gst_number = `Invalid GSTIN state code "${code}".`;
      }
    }

    setVendorForm((prev) => {
      const targetState = autoState || prev.state;
      if (upper.length >= 2 && targetState) {
        const valRes = validateGstinStateCode(upper, targetState);
        if (!valRes.isValid && valRes.error) {
          newErrors.gst_number = valRes.error;
        }
      }
      return {
        ...prev,
        gst_number: upper,
        state: autoState || prev.state,
      };
    });

    setVendorFormErrors(newErrors);
  };

  // Dynamic Vendor State change handler with GSTIN mismatch validation
  const handleVendorStateChange = (newState) => {
    let newErrors = { ...vendorFormErrors };
    delete newErrors.gst_number;
    if (vendorForm.gst_number && newState) {
      const valRes = validateGstinStateCode(vendorForm.gst_number, newState);
      if (!valRes.isValid && valRes.error) {
        newErrors.gst_number = valRes.error;
      }
    }
    setVendorForm((prev) => ({
      ...prev,
      state: newState,
    }));
    setVendorFormErrors(newErrors);
  };

  // Fetch company details to retrieve logged-in user's company state
  const fetchCompanyDetails = useCallback(async () => {
    try {
      const [resComp, resAuth] = await Promise.all([
        fetch('/api/company'),
        fetch('/api/auth/me'),
      ]);
      const dataComp = await resComp.json().catch(() => ({}));
      const dataAuth = await resAuth.json().catch(() => ({}));

      const raw = dataComp.company?.state || dataAuth.company?.state || '';
      if (raw) {
        const resolved = resolveIndianState(raw);
        setCompanyState(resolved);
        // Pre-populate vendor create form state based on the user's company state
        setVendorForm((prev) => ({
          ...prev,
          state: prev.state && prev.state !== 'Tamil Nadu' && prev.state !== raw ? prev.state : resolved,
        }));
      }
    } catch (err) {
      console.error('Failed to fetch company details:', err);
    }
  }, []);

  useEffect(() => {
    fetchCompanyDetails();
  }, [fetchCompanyDetails]);

  // ==========================================
  // DATA FETCHING: VENDORS
  // ==========================================
  const fetchVendors = useCallback(async (preserveSelectedId = null) => {
    try {
      setVendorsLoading(true);
      const res = await fetch('/api/parties?type=Vendor');
      const data = await res.json();
      if (data.success) {
        const list = Array.isArray(data.parties) ? data.parties : (Array.isArray(data.vendors) ? data.vendors : []);
        setVendors(list);

        if (data.company_state) {
          const resolved = resolveIndianState(data.company_state);
          setCompanyState(resolved);
          setVendorForm((prev) => ({
            ...prev,
            state: prev.state && prev.state !== 'Tamil Nadu' && prev.state !== data.company_state ? prev.state : resolved,
          }));
        }

        // Manage selected vendor state
        if (preserveSelectedId) {
          const matched = list.find((v) => v.id === preserveSelectedId);
          if (matched) {
            setSelectedVendor(matched);
            return;
          }
        }

        setSelectedVendor((prev) => {
          if (prev) {
            const stillExists = list.find((v) => v.id === prev.id);
            if (stillExists) return stillExists;
          }
          return list.length > 0 ? list[0] : null;
        });
      } else {
        showToast(data.message || 'Failed to load vendors.', 'error');
      }
    } catch (err) {
      console.error('Failed to fetch vendors:', err);
      showToast('Network error while loading vendors.', 'error');
    } finally {
      setVendorsLoading(false);
    }
  }, []);

  // Initial load
  useEffect(() => {
    fetchVendors();
  }, [fetchVendors]);

  // ==========================================
  // FILTERED LIST
  // ==========================================
  const filteredVendors = useMemo(() => {
    if (!vendorsSearch.trim()) return vendors;
    const q = vendorsSearch.toLowerCase().trim();
    return vendors.filter((v) => {
      const name = (v.party_name || '').toLowerCase();
      const mobile = (v.mobile || '').toLowerCase();
      const addr1 = (v.address_line1 || '').toLowerCase();
      const addr2 = (v.address_line2 || '').toLowerCase();
      const place = (v.place || '').toLowerCase();
      const state = (v.state || '').toLowerCase();
      const gst = (v.gst_number || '').toLowerCase();
      const pan = (v.pan_number || '').toLowerCase();
      const pincode = (v.pincode || '').toLowerCase();
      return (
        name.includes(q) ||
        mobile.includes(q) ||
        addr1.includes(q) ||
        addr2.includes(q) ||
        place.includes(q) ||
        state.includes(q) ||
        gst.includes(q) ||
        pan.includes(q) ||
        pincode.includes(q)
      );
    });
  }, [vendors, vendorsSearch]);

  useEffect(() => {
    setCurrentPage(1);
  }, [vendorsSearch, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredVendors.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedVendors = useMemo(() => {
    const start = (safeCurrentPage - 1) * pageSize;
    return filteredVendors.slice(start, start + pageSize);
  }, [filteredVendors, safeCurrentPage, pageSize]);

  // ==========================================
  // VENDOR VALIDATION
  // ==========================================
  const validateVendorForm = (form) => {
    const errors = {};
    if (!form.party_name?.trim()) {
      errors.party_name = 'Vendor Name is required.';
    }

    if (form.mobile?.trim()) {
      if (!/^\d{10}$/.test(form.mobile.trim())) {
        errors.mobile = 'Mobile number must be exactly 10 digits.';
      }
    }

    if (form.pincode?.trim()) {
      if (!/^\d{6}$/.test(form.pincode.trim())) {
        errors.pincode = 'Pincode must be exactly 6 digits.';
      }
    }

    if (form.gst_registration_type === 'Register') {
      if (!form.gst_number?.trim()) {
        errors.gst_number = 'GST Number is required for Registered vendors.';
      } else if (form.gst_number.trim().length > 15) {
        errors.gst_number = 'GST Number cannot exceed 15 characters.';
      }

      if (!form.pan_number?.trim()) {
        errors.pan_number = 'PAN Number is required for Registered vendors.';
      } else if (!/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(form.pan_number.trim().toUpperCase())) {
        errors.pan_number = 'Invalid PAN format (e.g., ABCDE1234F).';
      }
    }

    // Exact GSTIN State Code matching validation
    if (form.gst_number?.trim()) {
      const gstinVal = validateGstinStateCode(form.gst_number, form.state);
      if (!gstinVal.isValid && gstinVal.error) {
        errors.gst_number = gstinVal.error;
      }
    }

    return errors;
  };

  // ==========================================
  // VENDOR ACTIONS: CREATE
  // ==========================================
  const handleOpenCreateVendor = () => {
    if (!canCreate) return;
    const defaultState = resolveIndianState(companyState);
    setVendorForm({
      ...initialVendorForm,
      state: defaultState,
    });
    setVendorFormErrors({});
    setIsCreateVendorOpen(true);
  };

  const handleCreateVendorSubmit = async (e) => {
    e.preventDefault();
    const errors = validateVendorForm(vendorForm);
    if (Object.keys(errors).length > 0) {
      setVendorFormErrors(errors);
      return;
    }

    setVendorSubmitting(true);
    setVendorFormErrors({});

    try {
      const res = await fetch('/api/parties', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...vendorForm,
          type: 'Vendor',
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        setVendorFormErrors({ general: data.message || 'Failed to create vendor.' });
        showToast(data.message || 'Failed to create vendor.', 'error');
        return;
      }

      setIsCreateVendorOpen(false);
      setVendorForm({
        ...initialVendorForm,
        state: resolveIndianState(companyState),
      });
      showToast(data.message || 'Vendor created successfully.', 'success');

      // Refresh and auto-select new vendor
      await fetchVendors(data.party?.id || data.vendor?.id);
    } catch (err) {
      console.error('Error creating vendor:', err);
      setVendorFormErrors({ general: 'A network error occurred. Please try again.' });
      showToast('Network error while creating vendor.', 'error');
    } finally {
      setVendorSubmitting(false);
    }
  };

  // ==========================================
  // VENDOR ACTIONS: EDIT
  // ==========================================
  const handleOpenEditVendor = (vendor) => {
    if (!canEdit) return;
    setActiveVendor(vendor);
    setVendorForm({
      party_name: vendor.party_name || '',
      mobile: vendor.mobile || '',
      gst_registration_type: vendor.gst_registration_type || 'Unregistered',
      gst_number: vendor.gst_number || '',
      pan_number: vendor.pan_number || '',
      address_line1: vendor.address_line1 || '',
      address_line2: vendor.address_line2 || '',
      place: vendor.place || '',
      state: resolveIndianState(vendor.state || companyState),
      pincode: vendor.pincode || '',
    });
    setVendorFormErrors({});
    setIsEditVendorOpen(true);
  };

  const handleEditVendorSubmit = async (e) => {
    e.preventDefault();
    if (!activeVendor) return;

    const errors = validateVendorForm(vendorForm);
    if (Object.keys(errors).length > 0) {
      setVendorFormErrors(errors);
      return;
    }

    setVendorSubmitting(true);
    setVendorFormErrors({});

    try {
      const res = await fetch(`/api/parties/${activeVendor.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...vendorForm,
          type: 'Vendor',
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        setVendorFormErrors({ general: data.message || 'Failed to update vendor.' });
        showToast(data.message || 'Failed to update vendor.', 'error');
        return;
      }

      setIsEditVendorOpen(false);
      showToast(data.message || 'Vendor updated successfully.', 'success');

      // Update in state & refresh
      await fetchVendors(activeVendor.id);
    } catch (err) {
      console.error('Error updating vendor:', err);
      setVendorFormErrors({ general: 'A network error occurred. Please try again.' });
      showToast('Network error while updating vendor.', 'error');
    } finally {
      setVendorSubmitting(false);
    }
  };

  // ==========================================
  // VENDOR ACTIONS: DELETE
  // ==========================================
  const handleOpenDeleteVendor = (vendor) => {
    if (!canDelete) return;
    setActiveVendor(vendor);
    setIsDeleteVendorOpen(true);
  };

  const handleDeleteVendorConfirm = async () => {
    if (!activeVendor) return;

    setVendorSubmitting(true);
    try {
      const res = await fetch(`/api/parties/${activeVendor.id}`, {
        method: 'DELETE',
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        showToast(data.message || 'Failed to delete vendor.', 'error');
        return;
      }

      setIsDeleteVendorOpen(false);
      const deletedId = activeVendor.id;
      setActiveVendor(null);

      if (selectedVendor?.id === deletedId) {
        setSelectedVendor(null);
      }

      showToast(data.message || 'Vendor deleted successfully.', 'success');
      await fetchVendors();
    } catch (err) {
      console.error('Error deleting vendor:', err);
      showToast('Network error while deleting vendor.', 'error');
    } finally {
      setVendorSubmitting(false);
    }
  };

  // ==========================================
  // VENDOR ACTIONS: VIEW
  // ==========================================
  const handleOpenViewVendor = (vendor) => {
    setActiveVendor(vendor);
    setIsViewVendorOpen(true);
  };

  // Formatting helpers
  const formatDate = (isoString) => {
    if (!isoString) return '—';
    try {
      const d = new Date(isoString);
      return d.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    } catch (e) {
      return isoString;
    }
  };

  return (
    <div className="ps-management-container">
      {/* Toast Notification */}
      <ToastNotification notification={notification} onClose={() => setNotification(null)} />

      {/* VENDORS SECTION */}
      <section className="ps-table-section ps-single-table-section" aria-labelledby="vendors-heading">
        <div className="ps-section-top-block" style={{ gap: 10 }}>
          <div className="saas-page-header">
            <div className="saas-page-header-left">
              <div className="ps-title-row">
                <div className="ps-icon-badge badge-vendors">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 9l1-5h16l1 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9z" />
                    <line x1="3" y1="9" x2="21" y2="9" />
                    <path d="M9 22V12h6v10" />
                  </svg>
                </div>
                <h2 id="vendors-heading" className="ps-section-title">
                  <span>Vendors</span>
                  <span className="saas-count-pill">{vendors.length}</span>
                </h2>
              </div>

              <p className="ps-instruction-text">
                Manage your suppliers and vendor records for centering materials and equipment.
              </p>
            </div>

            {canCreate && (
              <button
                type="button"
                className="btn-primary ps-action-btn"
                onClick={handleOpenCreateVendor}
                id="create-vendor-btn"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                <span>Create Vendor</span>
              </button>
            )}
          </div>

          {/* Search + Reset Button */}
          <div className="ps-toolbar-row saas-toolbar-card">
            <div className="ps-search-box-expanded">
              <span className="um-search-icon" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
              </span>
              <input
                type="text"
                className="um-search-input"
                placeholder="Search Vendors (Name, Mobile, Place, GST)..."
                value={vendorsSearch}
                onChange={(e) => setVendorsSearch(e.target.value)}
                aria-label="Search Vendors"
                id="vendors-search-input"
              />
              {vendorsSearch && (
                <button
                  type="button"
                  className="um-search-clear-btn"
                  onClick={() => setVendorsSearch('')}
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

            <button
              type="button"
              className="saas-reset-btn"
              onClick={() => setVendorsSearch('')}
              disabled={!vendorsSearch}
              title="Reset search"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                <path d="M3 3v5h5" />
              </svg>
              <span>Reset</span>
            </button>
          </div>
        </div>

        {/* Vendors Table Card */}
        <div className="ps-fixed-table-card">
          {vendorsLoading ? (
            <div className="um-loading-state">
              <div className="spinner spinner-primary" style={{ width: 28, height: 28 }} />
              <span>Loading vendors...</span>
            </div>
          ) : filteredVendors.length === 0 ? (
            <div className="um-empty-state">
              <div className="um-empty-icon-wrap" style={{ background: '#f5f3ff', color: '#7c3aed' }}>
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 9l1-5h16l1 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9z" />
                  <line x1="3" y1="9" x2="21" y2="9" />
                  <path d="M9 22V12h6v10" />
                </svg>
              </div>
              <h3 className="um-empty-title">
                {vendorsSearch ? 'No vendors match your search' : 'No vendors created yet'}
              </h3>
              <p className="um-empty-desc">
                {vendorsSearch
                  ? `No vendor records matching "${vendorsSearch}". Try a different keyword.`
                  : 'Start by creating your first vendor using the "Create Vendor" button above.'}
              </p>
              {!vendorsSearch && canCreate && (
                <button type="button" className="btn-primary" onClick={handleOpenCreateVendor}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                  <span>Create Your First Vendor</span>
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="saas-desktop-table-wrap">
                <div className="ps-table-scroll-container">
                  <table className="um-table" id="vendors-data-table">
                    <thead>
                      <tr>
                        <th>Vendor Name</th>
                        <th>Mobile</th>
                        <th style={{ minWidth: 180 }}>Address</th>
                        <th>GST / PAN</th>
                        <th style={{ textAlign: 'right', minWidth: 120 }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedVendors.map((vendor) => {
                        const isSelected = selectedVendor?.id === vendor.id;
                        return (
                          <tr
                            key={vendor.id}
                            className={`ps-table-row ${isSelected ? 'ps-row-selected' : ''}`}
                            onClick={() => setSelectedVendor(vendor)}
                            id={`vendor-row-${vendor.id}`}
                          >
                            <td>
                              <div className="ps-name-cell">
                                <span className="ps-party-name">{vendor.party_name}</span>
                                <div className="ps-badge-group">
                                  <span
                                    className={`ps-tag ${
                                      vendor.gst_registration_type === 'Register'
                                        ? 'tag-registered'
                                        : 'tag-unregistered'
                                    }`}
                                  >
                                    {vendor.gst_registration_type === 'Register' ? 'Registered' : 'Unregistered'}
                                  </span>
                                </div>
                              </div>
                            </td>

                            <td>
                              <span className="ps-info-text">
                                {vendor.mobile ? (
                                  <span className="um-contact-cell">
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="um-cell-icon">
                                      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                                    </svg>
                                    {vendor.mobile}
                                  </span>
                                ) : (
                                  <span className="text-muted">—</span>
                                )}
                              </span>
                            </td>

                            <td>
                              {(() => {
                                const formattedAddress = formatFullAddress(vendor);
                                return formattedAddress ? (
                                  <div className="ps-address-cell" title={formattedAddress}>
                                    {formattedAddress}
                                  </div>
                                ) : (
                                  <span className="text-muted">—</span>
                                );
                              })()}
                            </td>

                            <td>
                              <div className="ps-tax-cell">
                                {vendor.gst_number ? (
                                  <span className="ps-gst-code" title="GST Number">
                                    <strong>GST:</strong> {vendor.gst_number}
                                  </span>
                                ) : null}
                                {vendor.pan_number ? (
                                  <span className="ps-pan-code" title="PAN Number">
                                    <strong>PAN:</strong> {vendor.pan_number}
                                  </span>
                                ) : null}
                                {!vendor.gst_number && !vendor.pan_number && (
                                  <span className="text-muted">—</span>
                                )}
                              </div>
                            </td>

                            <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                              <div className="um-actions-cell" style={{ justifyContent: 'flex-end' }}>
                                <button
                                  type="button"
                                  className="um-action-btn view-btn"
                                  title={`View ${vendor.party_name}`}
                                  onClick={() => handleOpenViewVendor(vendor)}
                                  id={`view-vendor-${vendor.id}`}
                                >
                                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                                    <circle cx="12" cy="12" r="3" />
                                  </svg>
                                </button>

                                {canEdit && (
                                  <button
                                    type="button"
                                    className="um-action-btn edit-btn"
                                    title={`Edit ${vendor.party_name}`}
                                    onClick={() => handleOpenEditVendor(vendor)}
                                    id={`edit-vendor-${vendor.id}`}
                                  >
                                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                                      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                                    </svg>
                                  </button>
                                )}

                                {canDelete && (
                                  <button
                                    type="button"
                                    className="um-action-btn delete-btn"
                                    title={`Delete ${vendor.party_name}`}
                                    onClick={() => handleOpenDeleteVendor(vendor)}
                                    id={`delete-vendor-${vendor.id}`}
                                  >
                                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                      <path d="M3 6h18" />
                                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                                    </svg>
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile Card List */}
              <div className="saas-mobile-cards-list">
                {paginatedVendors.map((vendor) => {
                  const formattedAddress = formatFullAddress(vendor);
                  return (
                    <div key={`mobile-vendor-${vendor.id}`} className="saas-mobile-card">
                      <div className="saas-mobile-card-top">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span className="saas-mobile-id-badge">{vendor.party_name}</span>
                          <span
                            className={`ps-tag ${
                              vendor.gst_registration_type === 'Register' ? 'tag-registered' : 'tag-unregistered'
                            }`}
                          >
                            {vendor.gst_registration_type === 'Register' ? 'Registered' : 'Unregistered'}
                          </span>
                        </div>

                        <div className="saas-mobile-card-actions">
                          <button
                            type="button"
                            className="um-action-btn view-btn"
                            title={`View ${vendor.party_name}`}
                            onClick={() => handleOpenViewVendor(vendor)}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                              <circle cx="12" cy="12" r="3" />
                            </svg>
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              className="um-action-btn edit-btn"
                              title={`Edit ${vendor.party_name}`}
                              onClick={() => handleOpenEditVendor(vendor)}
                            >
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                              </svg>
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              className="um-action-btn delete-btn"
                              title={`Delete ${vendor.party_name}`}
                              onClick={() => handleOpenDeleteVendor(vendor)}
                            >
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <path d="M3 6h18" />
                                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                              </svg>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="saas-mobile-card-lines">
                        {vendor.mobile && (
                          <div className="saas-mobile-card-line">
                            <svg className="saas-mobile-card-line-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                            </svg>
                            <span>{vendor.mobile}</span>
                          </div>
                        )}
                        {formattedAddress && (
                          <div className="saas-mobile-card-line">
                            <svg className="saas-mobile-card-line-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                              <circle cx="12" cy="10" r="3" />
                            </svg>
                            <span>{formattedAddress}</span>
                          </div>
                        )}
                        {(vendor.gst_number || vendor.pan_number) && (
                          <div className="saas-mobile-card-footer">
                            <span style={{ fontSize: '0.76rem', color: '#64748b' }}>
                              {vendor.gst_number ? `GST: ${vendor.gst_number}` : ''}
                              {vendor.gst_number && vendor.pan_number ? ' · ' : ''}
                              {vendor.pan_number ? `PAN: ${vendor.pan_number}` : ''}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <TablePaginationBar
                totalItems={filteredVendors.length}
                currentPage={safeCurrentPage}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
                onPageSizeChange={setPageSize}
                itemLabel="vendors"
              />
            </>
          )}
        </div>
      </section>

      {/* ========================================================================= */}
      {/* MODAL 1: CREATE VENDOR                                                    */}
      {/* ========================================================================= */}
      {isCreateVendorOpen && (
        <div className="um-modal-backdrop" onClick={() => !vendorSubmitting && setIsCreateVendorOpen(false)}>
          <div
            className="um-modal-dialog modal-wide"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-vendor-title"
          >
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon" style={{ background: '#f5f3ff', color: '#7c3aed' }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 9l1-5h16l1 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9z" />
                    <line x1="3" y1="9" x2="21" y2="9" />
                    <path d="M9 22V12h6v10" />
                  </svg>
                </div>
                <div>
                  <h3 id="create-vendor-title" className="um-modal-title">Create New Vendor</h3>
                  <p className="um-modal-subtitle">Add a vendor or material supplier to your company records</p>
                </div>
              </div>
              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => !vendorSubmitting && setIsCreateVendorOpen(false)}
                disabled={vendorSubmitting}
                aria-label="Close dialog"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleCreateVendorSubmit}>
              <div className="um-modal-body">
                {vendorFormErrors.general && (
                  <div className="um-form-alert error">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="8" x2="12" y2="12" />
                      <line x1="12" y1="16" x2="12.01" y2="16" />
                    </svg>
                    <span>{vendorFormErrors.general}</span>
                  </div>
                )}

                {/* Vendor Name & Mobile */}
                <div className="um-form-grid-2">
                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="create-vendor-name">
                      Vendor Name <span className="um-required">*</span>
                    </label>
                    <input
                      id="create-vendor-name"
                      type="text"
                      className={`um-form-input no-icon ${vendorFormErrors.party_name ? 'input-error' : ''}`}
                      placeholder="e.g., India Scaffolding Works"
                      value={vendorForm.party_name}
                      onChange={(e) => setVendorForm({ ...vendorForm, party_name: e.target.value })}
                      required
                    />
                    {vendorFormErrors.party_name && (
                      <span className="um-input-error">{vendorFormErrors.party_name}</span>
                    )}
                  </div>

                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="create-vendor-mobile">
                      Mobile Number
                    </label>
                    <input
                      id="create-vendor-mobile"
                      type="text"
                      maxLength={10}
                      className={`um-form-input no-icon ${vendorFormErrors.mobile ? 'input-error' : ''}`}
                      placeholder="10 digits (e.g., 9876543210)"
                      value={vendorForm.mobile}
                      onChange={(e) => setVendorForm({ ...vendorForm, mobile: e.target.value.replace(/\D/g, '') })}
                    />
                    {vendorFormErrors.mobile && (
                      <span className="um-input-error">{vendorFormErrors.mobile}</span>
                    )}
                  </div>
                </div>

                {/* Address Line 1 & 2 */}
                <div className="um-form-grid-2">
                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="create-vendor-addr1">
                      Address Line 1
                    </label>
                    <input
                      id="create-vendor-addr1"
                      type="text"
                      className="um-form-input no-icon"
                      placeholder="Building No, Street Name"
                      value={vendorForm.address_line1}
                      onChange={(e) => setVendorForm({ ...vendorForm, address_line1: e.target.value })}
                    />
                  </div>
                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="create-vendor-addr2">
                      Address Line 2
                    </label>
                    <input
                      id="create-vendor-addr2"
                      type="text"
                      className="um-form-input no-icon"
                      placeholder="Area or Landmark Name"
                      value={vendorForm.address_line2}
                      onChange={(e) => setVendorForm({ ...vendorForm, address_line2: e.target.value })}
                    />
                  </div>
                </div>

                {/* Place, State, Pincode */}
                <div className="um-form-grid-3">
                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="create-vendor-place">
                      Place / City
                    </label>
                    <input
                      id="create-vendor-place"
                      type="text"
                      className="um-form-input no-icon"
                      placeholder="City or town"
                      value={vendorForm.place}
                      onChange={(e) => setVendorForm({ ...vendorForm, place: e.target.value })}
                    />
                  </div>

                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="create-vendor-state">
                      State
                    </label>
                    <SearchableStateSelect
                      id="create-vendor-state"
                      name="state"
                      value={vendorForm.state}
                      onChange={handleVendorStateChange}
                      error={Boolean(vendorFormErrors.gst_number && !vendorForm.state)}
                    />
                  </div>

                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="create-vendor-pincode">
                      Pincode
                    </label>
                    <input
                      id="create-vendor-pincode"
                      type="text"
                      maxLength={6}
                      className={`um-form-input no-icon ${vendorFormErrors.pincode ? 'input-error' : ''}`}
                      placeholder="6 digits"
                      value={vendorForm.pincode}
                      onChange={(e) => setVendorForm({ ...vendorForm, pincode: e.target.value.replace(/\D/g, '') })}
                    />
                    {vendorFormErrors.pincode && (
                      <span className="um-input-error">{vendorFormErrors.pincode}</span>
                    )}
                  </div>
                </div>

                {/* GST Registration Type */}
                <div className="um-form-group">
                  <label className="um-form-label">GST Registration Type</label>
                  <div className="ps-radio-group">
                    <label className="ps-radio-label">
                      <input
                        type="radio"
                        name="create_vendor_gst_type"
                        value="Unregistered"
                        checked={vendorForm.gst_registration_type === 'Unregistered'}
                        onChange={(e) => setVendorForm({ ...vendorForm, gst_registration_type: e.target.value })}
                      />
                      <span>Unregistered</span>
                    </label>
                    <label className="ps-radio-label">
                      <input
                        type="radio"
                        name="create_vendor_gst_type"
                        value="Register"
                        checked={vendorForm.gst_registration_type === 'Register'}
                        onChange={(e) => setVendorForm({ ...vendorForm, gst_registration_type: e.target.value })}
                      />
                      <span>Registered</span>
                    </label>
                  </div>
                </div>

                {/* GST & PAN Numbers */}
                {vendorForm.gst_registration_type === 'Register' && (
                  <div className="um-form-grid-2 ps-fade-in">
                    <div className="um-form-group">
                      <label className="um-form-label" htmlFor="create-vendor-gst">
                        GST Number <span className="um-required">*</span>
                      </label>
                      <input
                        id="create-vendor-gst"
                        type="text"
                        maxLength={15}
                        className={`um-form-input no-icon ${vendorFormErrors.gst_number ? 'input-error' : ''}`}
                        placeholder={vendorForm.gst_registration_type === 'Register' ? `e.g. ${getGstinCodeByState(vendorForm.state) || ''}AAAAA0000A1Z5` : ''}
                        value={vendorForm.gst_number}
                        onChange={(e) => handleVendorGstinChange(e.target.value)}
                      />
                      {vendorFormErrors.gst_number && (
                        <span className="um-input-error">{vendorFormErrors.gst_number}</span>
                      )}
                    </div>

                    <div className="um-form-group">
                      <label className="um-form-label" htmlFor="create-vendor-pan">
                        PAN Number <span className="um-required">*</span>
                      </label>
                      <input
                        id="create-vendor-pan"
                        type="text"
                        maxLength={10}
                        className={`um-form-input no-icon ${vendorFormErrors.pan_number ? 'input-error' : ''}`}
                        placeholder="10-digit PAN (e.g. ABCDE1234F)"
                        value={vendorForm.pan_number}
                        onChange={(e) => setVendorForm({ ...vendorForm, pan_number: e.target.value.toUpperCase() })}
                      />
                      {vendorFormErrors.pan_number && (
                        <span className="um-input-error">{vendorFormErrors.pan_number}</span>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="um-modal-footer">
                <button
                  type="button"
                  className="btn-modal-cancel"
                  onClick={() => setIsCreateVendorOpen(false)}
                  disabled={vendorSubmitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-modal-submit"
                  disabled={vendorSubmitting}
                  id="submit-create-vendor-btn"
                >
                  {vendorSubmitting ? (
                    <>
                      <div className="spinner spinner-white" style={{ width: 14, height: 14 }} />
                      <span>Creating Vendor...</span>
                    </>
                  ) : (
                    <span>Create Vendor</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: EDIT VENDOR                                                      */}
      {/* ========================================================================= */}
      {isEditVendorOpen && activeVendor && (
        <div className="um-modal-backdrop" onClick={() => !vendorSubmitting && setIsEditVendorOpen(false)}>
          <div
            className="um-modal-dialog modal-wide"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-vendor-title"
          >
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon" style={{ background: '#f5f3ff', color: '#7c3aed' }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                  </svg>
                </div>
                <div>
                  <h3 id="edit-vendor-title" className="um-modal-title">Edit Vendor Details</h3>
                  <p className="um-modal-subtitle">Update information for {activeVendor.party_name}</p>
                </div>
              </div>
              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => !vendorSubmitting && setIsEditVendorOpen(false)}
                disabled={vendorSubmitting}
                aria-label="Close dialog"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleEditVendorSubmit}>
              <div className="um-modal-body">
                {vendorFormErrors.general && (
                  <div className="um-form-alert error">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="8" x2="12" y2="12" />
                      <line x1="12" y1="16" x2="12.01" y2="16" />
                    </svg>
                    <span>{vendorFormErrors.general}</span>
                  </div>
                )}

                {/* Vendor Name & Mobile */}
                <div className="um-form-grid-2">
                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="edit-vendor-name">
                      Vendor Name <span className="um-required">*</span>
                    </label>
                    <input
                      id="edit-vendor-name"
                      type="text"
                      className={`um-form-input no-icon ${vendorFormErrors.party_name ? 'input-error' : ''}`}
                      value={vendorForm.party_name}
                      onChange={(e) => setVendorForm({ ...vendorForm, party_name: e.target.value })}
                      required
                    />
                    {vendorFormErrors.party_name && (
                      <span className="um-input-error">{vendorFormErrors.party_name}</span>
                    )}
                  </div>

                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="edit-vendor-mobile">
                      Mobile Number
                    </label>
                    <input
                      id="edit-vendor-mobile"
                      type="text"
                      maxLength={10}
                      className={`um-form-input no-icon ${vendorFormErrors.mobile ? 'input-error' : ''}`}
                      value={vendorForm.mobile}
                      onChange={(e) => setVendorForm({ ...vendorForm, mobile: e.target.value.replace(/\D/g, '') })}
                    />
                    {vendorFormErrors.mobile && (
                      <span className="um-input-error">{vendorFormErrors.mobile}</span>
                    )}
                  </div>
                </div>

                {/* GST Registration Type */}
                <div className="um-form-group">
                  <label className="um-form-label">GST Registration Type</label>
                  <div className="ps-radio-group">
                    <label className="ps-radio-label">
                      <input
                        type="radio"
                        name="edit_vendor_gst_type"
                        value="Unregistered"
                        checked={vendorForm.gst_registration_type === 'Unregistered'}
                        onChange={(e) => setVendorForm({ ...vendorForm, gst_registration_type: e.target.value })}
                      />
                      <span>Unregistered</span>
                    </label>
                    <label className="ps-radio-label">
                      <input
                        type="radio"
                        name="edit_vendor_gst_type"
                        value="Register"
                        checked={vendorForm.gst_registration_type === 'Register'}
                        onChange={(e) => setVendorForm({ ...vendorForm, gst_registration_type: e.target.value })}
                      />
                      <span>Registered</span>
                    </label>
                  </div>
                </div>

                {/* GST & PAN Numbers */}
                {vendorForm.gst_registration_type === 'Register' && (
                  <div className="um-form-grid-2 ps-fade-in">
                    <div className="um-form-group">
                      <label className="um-form-label" htmlFor="edit-vendor-gst">
                        GST Number <span className="um-required">*</span>
                      </label>
                      <input
                        id="edit-vendor-gst"
                        type="text"
                        maxLength={15}
                        className={`um-form-input no-icon ${vendorFormErrors.gst_number ? 'input-error' : ''}`}
                        placeholder={vendorForm.gst_registration_type === 'Register' ? `e.g. ${getGstinCodeByState(vendorForm.state) || ''}AAAAA0000A1Z5` : ''}
                        value={vendorForm.gst_number}
                        onChange={(e) => handleVendorGstinChange(e.target.value)}
                      />
                      {vendorFormErrors.gst_number && (
                        <span className="um-input-error">{vendorFormErrors.gst_number}</span>
                      )}
                    </div>

                    <div className="um-form-group">
                      <label className="um-form-label" htmlFor="edit-vendor-pan">
                        PAN Number <span className="um-required">*</span>
                      </label>
                      <input
                        id="edit-vendor-pan"
                        type="text"
                        maxLength={10}
                        className={`um-form-input no-icon ${vendorFormErrors.pan_number ? 'input-error' : ''}`}
                        value={vendorForm.pan_number}
                        onChange={(e) => setVendorForm({ ...vendorForm, pan_number: e.target.value.toUpperCase() })}
                      />
                      {vendorFormErrors.pan_number && (
                        <span className="um-input-error">{vendorFormErrors.pan_number}</span>
                      )}
                    </div>
                  </div>
                )}

                {/* Address Line 1 & 2 */}
                <div className="um-form-grid-2">
                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="edit-vendor-addr1">
                      Address Line 1
                    </label>
                    <input
                      id="edit-vendor-addr1"
                      type="text"
                      className="um-form-input no-icon"
                      value={vendorForm.address_line1}
                      onChange={(e) => setVendorForm({ ...vendorForm, address_line1: e.target.value })}
                    />
                  </div>
                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="edit-vendor-addr2">
                      Address Line 2
                    </label>
                    <input
                      id="edit-vendor-addr2"
                      type="text"
                      className="um-form-input no-icon"
                      value={vendorForm.address_line2}
                      onChange={(e) => setVendorForm({ ...vendorForm, address_line2: e.target.value })}
                    />
                  </div>
                </div>

                {/* Place, State, Pincode */}
                <div className="um-form-grid-3">
                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="edit-vendor-place">
                      Place / City
                    </label>
                    <input
                      id="edit-vendor-place"
                      type="text"
                      className="um-form-input no-icon"
                      value={vendorForm.place}
                      onChange={(e) => setVendorForm({ ...vendorForm, place: e.target.value })}
                    />
                  </div>

                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="edit-vendor-state">
                      State
                    </label>
                    <SearchableStateSelect
                      id="edit-vendor-state"
                      name="state"
                      value={vendorForm.state}
                      onChange={handleVendorStateChange}
                      error={Boolean(vendorFormErrors.gst_number && !vendorForm.state)}
                    />
                  </div>

                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="edit-vendor-pincode">
                      Pincode
                    </label>
                    <input
                      id="edit-vendor-pincode"
                      type="text"
                      maxLength={6}
                      className={`um-form-input no-icon ${vendorFormErrors.pincode ? 'input-error' : ''}`}
                      value={vendorForm.pincode}
                      onChange={(e) => setVendorForm({ ...vendorForm, pincode: e.target.value.replace(/\D/g, '') })}
                    />
                    {vendorFormErrors.pincode && (
                      <span className="um-input-error">{vendorFormErrors.pincode}</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="um-modal-footer">
                <button
                  type="button"
                  className="btn-modal-cancel"
                  onClick={() => setIsEditVendorOpen(false)}
                  disabled={vendorSubmitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-modal-submit"
                  disabled={vendorSubmitting}
                  id="submit-edit-vendor-btn"
                >
                  {vendorSubmitting ? (
                    <>
                      <div className="spinner spinner-white" style={{ width: 14, height: 14 }} />
                      <span>Updating Vendor...</span>
                    </>
                  ) : (
                    <span>Update Vendor</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: DELETE VENDOR CONFIRMATION                                       */}
      {/* ========================================================================= */}
      {isDeleteVendorOpen && activeVendor && (
        <div className="um-modal-backdrop" onClick={() => !vendorSubmitting && setIsDeleteVendorOpen(false)}>
          <div
            className="um-modal-dialog modal-danger"
            onClick={(e) => e.stopPropagation()}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-vendor-title"
          >
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon icon-danger">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                    <line x1="12" y1="9" x2="12" y2="13" />
                    <line x1="12" y1="17" x2="12.01" y2="17" />
                  </svg>
                </div>
                <div>
                  <h3 id="delete-vendor-title" className="um-modal-title">Delete Vendor?</h3>
                  <p className="um-modal-subtitle">Permanent action cannot be undone</p>
                </div>
              </div>
              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => !vendorSubmitting && setIsDeleteVendorOpen(false)}
                disabled={vendorSubmitting}
                aria-label="Close dialog"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <div className="um-modal-body">
              <p style={{ color: 'var(--slate-700)', fontSize: '0.94rem', lineHeight: 1.6 }}>
                Are you sure you want to delete vendor{' '}
                <strong style={{ color: 'var(--slate-900)' }}>{activeVendor.party_name}</strong>?
              </p>
            </div>

            <div className="um-modal-footer">
              <button
                type="button"
                className="btn-modal-cancel"
                onClick={() => setIsDeleteVendorOpen(false)}
                disabled={vendorSubmitting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-modal-delete btn-modal-danger"
                onClick={handleDeleteVendorConfirm}
                disabled={vendorSubmitting}
                id="confirm-delete-vendor-btn"
              >
                {vendorSubmitting ? (
                  <>
                    <div className="spinner spinner-white" style={{ width: 14, height: 14 }} />
                    <span>Deleting Vendor...</span>
                  </>
                ) : (
                  <span>Delete Vendor</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 4: VIEW VENDOR DETAILS                                              */}
      {/* ========================================================================= */}
      {isViewVendorOpen && activeVendor && (
        <div className="um-modal-backdrop" onClick={() => setIsViewVendorOpen(false)}>
          <div
            className="um-modal-dialog"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="view-vendor-title"
          >
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon" style={{ background: '#f5f3ff', color: '#7c3aed' }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 9l1-5h16l1 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9z" />
                    <line x1="3" y1="9" x2="21" y2="9" />
                    <path d="M9 22V12h6v10" />
                  </svg>
                </div>
                <div>
                  <h3 id="view-vendor-title" className="um-modal-title">{activeVendor.party_name}</h3>
                  <p className="um-modal-subtitle">Vendor Details &amp; Registration Information</p>
                </div>
              </div>
              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => setIsViewVendorOpen(false)}
                aria-label="Close dialog"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <div className="um-modal-body">
              <div className="ps-view-grid">
                <div className="ps-view-item">
                  <span className="ps-view-label">Registration Type</span>
                  <span className="ps-view-val">
                    <span
                      className={`ps-tag ${
                        activeVendor.gst_registration_type === 'Register'
                          ? 'tag-registered'
                          : 'tag-unregistered'
                      }`}
                    >
                      {activeVendor.gst_registration_type === 'Register' ? 'Registered' : 'Unregistered'}
                    </span>
                  </span>
                </div>

                <div className="ps-view-item">
                  <span className="ps-view-label">Mobile Number</span>
                  <span className="ps-view-val">{activeVendor.mobile || '—'}</span>
                </div>

                <div className="ps-view-item">
                  <span className="ps-view-label">GST Number</span>
                  <span className="ps-view-val">{activeVendor.gst_number || '—'}</span>
                </div>

                <div className="ps-view-item">
                  <span className="ps-view-label">PAN Number</span>
                  <span className="ps-view-val">{activeVendor.pan_number || '—'}</span>
                </div>

                <div className="ps-view-item full-width">
                  <span className="ps-view-label">Full Address</span>
                  <span className="ps-view-val">
                    {[
                      activeVendor.address_line1,
                      activeVendor.address_line2,
                      activeVendor.place,
                      activeVendor.state,
                      activeVendor.pincode,
                    ]
                      .filter(Boolean)
                      .join(', ') || 'No address provided'}
                  </span>
                </div>
              </div>
            </div>

            <div className="um-modal-footer">
              <button
                type="button"
                className="btn-modal-cancel"
                onClick={() => setIsViewVendorOpen(false)}
              >
                Close
              </button>
              {canEdit && (
                <button
                  type="button"
                  className="btn-modal-submit"
                  onClick={() => {
                    setIsViewVendorOpen(false);
                    handleOpenEditVendor(activeVendor);
                  }}
                >
                  Edit Vendor
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
