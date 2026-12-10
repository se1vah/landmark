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
import { usePermissions } from '@/components/PermissionContext';
import TablePaginationBar from '@/components/TablePaginationBar';

export default function SitesPageView() {
  const { canCreate, canEdit, canDelete } = usePermissions();
  const [sites, setSites] = useState([]);
  const [parties, setParties] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Notification Toast
  const [notification, setNotification] = useState(null);
  const showToast = (message, type = 'success') => {
    setNotification({ type, message });
    setTimeout(() => {
      setNotification((curr) => (curr?.message === message ? null : curr));
    }, 4500);
  };

  // Modals state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isViewOpen, setIsViewOpen] = useState(false);
  const [activeSite, setActiveSite] = useState(null);

  const initialForm = {
    party_id: '',
    site_address1: '',
    site_address_line2: '',
    place: '',
    state: 'Tamil Nadu',
    pincode: '',
    opening_balance: '0.00',
    tax_type: 'none',
    gst_rate: '',
    ship_to_gstin: '',
    notes: '',
    sez: false,
  };

  const [siteForm, setSiteForm] = useState(initialForm);
  const [siteFormErrors, setSiteFormErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [companyState, setCompanyState] = useState('');

  const normalizeState = (st) => (st ? String(st).trim().toLowerCase() : '');
  const effectiveCompanyState = resolveIndianState(companyState);
  const isIntraState = normalizeState(siteForm.state) === normalizeState(effectiveCompanyState);

  // Dynamically update state, auto-reset tax configuration, and validate GSTIN
  const handleSiteStateChange = (newState) => {
    const isNewIntra = normalizeState(newState) === normalizeState(effectiveCompanyState);
    let newTaxType = siteForm.tax_type;
    let newSez = siteForm.sez;

    if (isNewIntra && newTaxType === 'igst') {
      newTaxType = 'none';
      newSez = false;
    } else if (!isNewIntra && newTaxType === 'sgst_cgst') {
      newTaxType = 'none';
    }

    setSiteForm((prev) => ({
      ...prev,
      state: newState,
      tax_type: newTaxType,
      sez: newTaxType === 'igst' ? newSez : false,
    }));

    setSiteFormErrors((prev) => {
      const next = { ...prev };
      delete next.ship_to_gstin;
      if (siteForm.ship_to_gstin && newState) {
        const valRes = validateGstinStateCode(siteForm.ship_to_gstin, newState);
        if (!valRes.isValid && valRes.error) {
          next.ship_to_gstin = valRes.error;
        }
      }
      return next;
    });
  };

  // Dynamic Site Ship To GSTIN handler with auto state selection and validation
  const handleShipToGstinChange = (value) => {
    const upper = value.toUpperCase();
    let autoState = null;
    let newErrors = { ...siteFormErrors };
    delete newErrors.ship_to_gstin;

    if (upper.length >= 2) {
      const code = extractGstinStateCode(upper);
      const matched = getStateByGstinCode(code);
      if (matched) {
        autoState = matched.name;
      } else {
        newErrors.ship_to_gstin = `Invalid GSTIN state code "${code}".`;
      }
    }

    setSiteForm((prev) => {
      const targetState = autoState || prev.state;
      const isNewIntra = normalizeState(targetState) === normalizeState(effectiveCompanyState);
      let newTaxType = prev.tax_type;
      let newSez = prev.sez;

      if (autoState) {
        if (isNewIntra && newTaxType === 'igst') {
          newTaxType = 'none';
          newSez = false;
        } else if (!isNewIntra && newTaxType === 'sgst_cgst') {
          newTaxType = 'none';
        }
      }

      if (upper.length >= 2 && targetState) {
        const valRes = validateGstinStateCode(upper, targetState);
        if (!valRes.isValid && valRes.error) {
          newErrors.ship_to_gstin = valRes.error;
        }
      }

      return {
        ...prev,
        ship_to_gstin: upper,
        state: targetState,
        tax_type: newTaxType,
        sez: newTaxType === 'igst' ? newSez : false,
      };
    });

    setSiteFormErrors(newErrors);
  };

  // Fetch sites and parties
  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      const [resSites, resParties, resCompany, resAuth] = await Promise.all([
        fetch('/api/sites'),
        fetch('/api/parties'),
        fetch('/api/company'),
        fetch('/api/auth/me'),
      ]);

      const dataSites = await resSites.json().catch(() => ({}));
      const dataParties = await resParties.json().catch(() => ({}));
      const dataCompany = await resCompany.json().catch(() => ({}));
      const dataAuth = await resAuth.json().catch(() => ({}));

      if (dataSites.success && Array.isArray(dataSites.sites)) {
        setSites(dataSites.sites);
      }

      const rawCompState =
        dataSites.company_state ||
        dataCompany.company?.state ||
        dataAuth.company?.state ||
        '';
      if (rawCompState) {
        const resolved = resolveIndianState(rawCompState);
        setCompanyState(resolved);
        // Pre-populate site create form state based on the user's company state
        setSiteForm((prev) => ({
          ...prev,
          state: prev.state && prev.state !== 'Tamil Nadu' && prev.state !== rawCompState ? prev.state : resolved,
        }));
      }

      if (dataParties.success && Array.isArray(dataParties.parties)) {
        setParties(dataParties.parties);
      }
    } catch (err) {
      console.error('Error fetching sites:', err);
      showToast('Failed to load sites data.', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Search filter
  const filteredSites = useMemo(() => {
    if (!search.trim()) return sites;
    const q = search.toLowerCase().trim();
    return sites.filter((s) => {
      return (
        s.party_name?.toLowerCase().includes(q) ||
        s.site_address1?.toLowerCase().includes(q) ||
        s.site_address_line2?.toLowerCase().includes(q) ||
        s.place?.toLowerCase().includes(q) ||
        s.state?.toLowerCase().includes(q) ||
        s.pincode?.includes(q) ||
        s.ship_to_gstin?.toLowerCase().includes(q) ||
        s.notes?.toLowerCase().includes(q)
      );
    });
  }, [sites, search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredSites.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedSites = useMemo(() => {
    const start = (safeCurrentPage - 1) * pageSize;
    return filteredSites.slice(start, start + pageSize);
  }, [filteredSites, safeCurrentPage, pageSize]);

  // Validation
  const validateSiteForm = () => {
    const errors = {};
    if (!siteForm.party_id) {
      errors.party_id = 'Please select a party.';
    }
    if (!siteForm.site_address1?.trim()) {
      errors.site_address1 = 'Site address (Line 1) is required.';
    }
    if (!siteForm.place?.trim()) {
      errors.place = 'Place/City is required.';
    }
    if (!siteForm.state?.trim()) {
      errors.state = 'State is required.';
    }
    if (siteForm.pincode && !/^\d{6}$/.test(siteForm.pincode.trim())) {
      errors.pincode = 'Pincode must be a valid 6-digit number.';
    }
    if (siteForm.opening_balance !== '' && siteForm.opening_balance !== null) {
      const num = parseFloat(siteForm.opening_balance);
      if (isNaN(num)) {
        errors.opening_balance = 'Opening balance must be a valid number.';
      }
    }
    // Exact GSTIN State Code matching validation for ship_to_gstin
    if (siteForm.ship_to_gstin?.trim()) {
      if (siteForm.ship_to_gstin.trim().length > 15) {
        errors.ship_to_gstin = 'Ship to GSTIN cannot exceed 15 characters.';
      } else {
        const gstinVal = validateGstinStateCode(siteForm.ship_to_gstin, siteForm.state);
        if (!gstinVal.isValid && gstinVal.error) {
          errors.ship_to_gstin = gstinVal.error;
        }
      }
    }

    // Tax conditional validation
    if (siteForm.tax_type !== 'none') {
      if (isIntraState && siteForm.tax_type === 'igst') {
        errors.tax_type = 'IGST (Inter-state) cannot be selected when Site State matches Company State.';
      } else if (!isIntraState && siteForm.tax_type === 'sgst_cgst') {
        errors.tax_type = 'SGST + CGST (Intra-state) cannot be selected when Site State differs from Company State.';
      }

      if (siteForm.gst_rate !== '' && siteForm.gst_rate !== null && siteForm.gst_rate !== undefined) {
        const rate = parseFloat(siteForm.gst_rate);
        if (isNaN(rate) || rate < 0 || rate > 100) {
          errors.gst_rate = 'GST Rate must be a valid percentage between 0 and 100.';
        }
      }
    }
    setSiteFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  // Create
  const handleOpenCreate = () => {
    if (!canCreate) return;
    const defaultState = resolveIndianState(companyState);
    setSiteForm({
      ...initialForm,
      party_id: parties.length > 0 ? String(parties[0].id) : '',
      state: defaultState,
    });
    setSiteFormErrors({});
    setIsCreateOpen(true);
  };

  const handleCreateSite = async (e) => {
    e.preventDefault();
    if (!validateSiteForm()) return;
    try {
      setSubmitting(true);
      const res = await fetch('/api/sites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(siteForm),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast(data.message || 'Failed to create site.', 'error');
        return;
      }
      showToast('Site created successfully.');
      setIsCreateOpen(false);
      setSiteForm({
        ...initialForm,
        state: resolveIndianState(companyState),
      });
      await fetchData();
    } catch (err) {
      console.error('Error creating site:', err);
      showToast('Network error while creating site.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // Edit
  const handleOpenEdit = (site) => {
    if (!canEdit) return;
    setActiveSite(site);
    let taxType = 'none';
    if (site.SGST_CGST) taxType = 'sgst_cgst';
    else if (site.IGST) taxType = 'igst';

    setSiteForm({
      party_id: String(site.party_id),
      site_address1: site.site_address1 || '',
      site_address_line2: site.site_address_line2 || '',
      place: site.place || '',
      state: resolveIndianState(site.state || effectiveCompanyState),
      pincode: site.pincode || '',
      opening_balance: String(site.opening_balance ?? '0.00'),
      tax_type: taxType,
      gst_rate: site.gst_rate !== null && site.gst_rate !== undefined ? String(site.gst_rate) : '',
      ship_to_gstin: site.ship_to_gstin || '',
      notes: site.notes || '',
      sez: Boolean(site.sez),
    });
    setSiteFormErrors({});
    setIsEditOpen(true);
  };

  const handleUpdateSite = async (e) => {
    e.preventDefault();
    if (!activeSite || !validateSiteForm()) return;
    try {
      setSubmitting(true);
      const res = await fetch(`/api/sites/${activeSite.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(siteForm),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast(data.message || 'Failed to update site.', 'error');
        return;
      }
      showToast('Site updated successfully.');
      setIsEditOpen(false);
      await fetchData();
    } catch (err) {
      console.error('Error updating site:', err);
      showToast('Network error while updating site.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // Delete
  const handleOpenDelete = (site) => {
    if (!canDelete) return;
    setActiveSite(site);
    setIsDeleteOpen(true);
  };

  const handleDeleteSite = async () => {
    if (!activeSite) return;
    try {
      setSubmitting(true);
      const res = await fetch(`/api/sites/${activeSite.id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast(data.message || 'Failed to delete site.', 'error');
        return;
      }
      showToast(data.message || 'Site deleted successfully.');
      setIsDeleteOpen(false);
      await fetchData();
    } catch (err) {
      console.error('Error deleting site:', err);
      showToast('Network error while deleting site.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // View
  const handleOpenView = (site) => {
    setActiveSite(site);
    setIsViewOpen(true);
  };

  const formatCurrency = (val) => {
    const num = parseFloat(val);
    if (isNaN(num)) return '₹0.00';
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
    }).format(num);
  };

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

      <section className="ps-table-section" aria-labelledby="sites-page-heading">
        <div className="ps-section-top-block" style={{ gap: 10 }}>
          <div className="saas-page-header">
            <div className="saas-page-header-left">
              <div className="ps-title-row">
                <div className="ps-icon-badge badge-sites">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                    <polyline points="9 22 9 12 15 12 15 22" />
                  </svg>
                </div>
                <h2 id="sites-page-heading" className="ps-section-title">
                  <span>Sites</span>
                  <span className="saas-count-pill">{sites.length}</span>
                </h2>
              </div>
            </div>

            {canCreate && (
              <button
                type="button"
                className="btn-primary ps-action-btn"
                onClick={handleOpenCreate}
                id="create-site-page-btn"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                <span>Create Site</span>
              </button>
            )}
          </div>

          {/* Horizontal Search Input + Reset */}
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
                placeholder="Search Sites (Party, Address, Place, Bill/Account)..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search Sites"
                id="sites-page-search-input"
              />
              {search && (
                <button
                  type="button"
                  className="um-search-clear-btn"
                  onClick={() => setSearch('')}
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
              onClick={() => setSearch('')}
              disabled={!search}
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

        {/* Sites Table Card */}
        <div className="ps-fixed-table-card">
          {loading ? (
            <div className="um-loading-state">
              <div className="spinner spinner-primary" style={{ width: 28, height: 28 }} />
              <span>Loading sites...</span>
            </div>
          ) : filteredSites.length === 0 ? (
            <div className="um-empty-state">
              <div className="um-empty-icon-wrap">
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                  <polyline points="9 22 9 12 15 12 15 22" />
                </svg>
              </div>
              <h3 className="um-empty-title">
                {search ? 'No sites match your search' : 'No sites created yet'}
              </h3>
              <p className="um-empty-desc">
                {search
                  ? `No site records matching "${search}". Try a different keyword.`
                  : 'Start by creating your first site using the "Create Site" button above.'}
              </p>
              {!search && canCreate && (
                <button type="button" className="btn-primary" onClick={handleOpenCreate}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                  <span>Create Your First Site</span>
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="saas-desktop-table-wrap">
                <div className="ps-table-scroll-container">
                  <table className="um-table" id="sites-page-data-table">
                    <thead>
                      <tr>
                        <th>Party Name</th>
                        <th>Site Address</th>
                        <th>Place &amp; State</th>
                        <th>Opening Balance</th>
                        <th>Tax Config</th>
                        <th style={{ textAlign: 'right', minWidth: 120 }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedSites.map((site) => (
                        <tr key={site.id} id={`sites-page-row-${site.id}`}>
                          <td>
                            <span className="ps-party-name" style={{ color: 'var(--primary-700)' }}>
                              {site.party_name || '—'}
                            </span>
                          </td>

                          <td>
                            <div className="ps-name-cell">
                              <span className="ps-party-name">{site.site_address1}</span>
                              {site.site_address_line2 && (
                                <span className="ps-address-sub">{site.site_address_line2}</span>
                              )}
                            </div>
                          </td>

                          <td>
                            <div className="ps-location-cell">
                              <span className="ps-place-text">
                                {site.place || '—'}
                                {site.pincode ? ` - ${site.pincode}` : ''}
                              </span>
                              <span className="ps-state-text">{site.state || ''}</span>
                            </div>
                          </td>

                          <td>
                            <span className="ps-balance-text">
                              {formatCurrency(site.opening_balance)}
                            </span>
                          </td>

                          <td>
                            {site.SGST_CGST ? (
                              <span className="ps-tax-pill pill-sgst">
                                SGST + CGST{site.gst_rate !== null && site.gst_rate !== undefined ? ` (${site.gst_rate}%)` : ''}
                              </span>
                            ) : site.IGST ? (
                              <span className="ps-tax-pill pill-igst">
                                IGST{site.gst_rate !== null && site.gst_rate !== undefined ? ` (${site.gst_rate}%)` : ''}{site.sez ? ' • SEZ' : ''}
                              </span>
                            ) : (
                              <span className="ps-tax-pill pill-exempt">Exempt</span>
                            )}
                          </td>

                          <td style={{ textAlign: 'right' }}>
                            <div className="um-actions-cell" style={{ justifyContent: 'flex-end' }}>
                              <button
                                type="button"
                                className="um-action-btn view-btn"
                                title={`View site ${site.site_address1}`}
                                onClick={() => handleOpenView(site)}
                                id={`view-site-page-${site.id}`}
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
                                  title={`Edit site ${site.site_address1}`}
                                  onClick={() => handleOpenEdit(site)}
                                  id={`edit-site-page-${site.id}`}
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
                                  title={`Delete site ${site.site_address1}`}
                                  onClick={() => handleOpenDelete(site)}
                                  id={`delete-site-page-${site.id}`}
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
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile Card List */}
              <div className="saas-mobile-cards-list">
                {paginatedSites.map((site) => (
                  <div key={`mobile-site-page-${site.id}`} className="saas-mobile-card">
                    <div className="saas-mobile-card-top">
                      <div>
                        {site.SGST_CGST ? (
                          <span className="ps-tax-pill pill-sgst">
                            SGST + CGST{site.gst_rate !== null && site.gst_rate !== undefined ? ` (${site.gst_rate}%)` : ''}
                          </span>
                        ) : site.IGST ? (
                          <span className="ps-tax-pill pill-igst">
                            IGST{site.gst_rate !== null && site.gst_rate !== undefined ? ` (${site.gst_rate}%)` : ''}{site.sez ? ' • SEZ' : ''}
                          </span>
                        ) : (
                          <span className="ps-tax-pill pill-exempt">Exempt</span>
                        )}
                      </div>

                      <div className="saas-mobile-card-actions">
                        <button
                          type="button"
                          className="um-action-btn view-btn"
                          title={`View site ${site.site_address1}`}
                          onClick={() => handleOpenView(site)}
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
                            title={`Edit site ${site.site_address1}`}
                            onClick={() => handleOpenEdit(site)}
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
                            title={`Delete site ${site.site_address1}`}
                            onClick={() => handleOpenDelete(site)}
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
                      <div className="saas-mobile-card-line" style={{ fontWeight: 700, color: '#1d4ed8' }}>
                        {site.party_name || '—'}
                      </div>
                      <div className="saas-mobile-card-line" style={{ fontWeight: 600, color: '#0f172a' }}>
                        <span>
                          {site.site_address1}
                          {site.site_address_line2 ? `, ${site.site_address_line2}` : ''}
                        </span>
                      </div>
                      <div className="saas-mobile-card-line" style={{ fontSize: '0.8rem', color: '#475569' }}>
                        <span>
                          {site.place || '—'}{site.pincode ? ` - ${site.pincode}` : ''}{site.state ? `, ${site.state}` : ''}
                        </span>
                      </div>
                      <div className="saas-mobile-card-footer">
                        <span style={{ fontSize: '0.76rem', color: '#64748b' }}>Opening Balance</span>
                        <span className="saas-mobile-amount">{formatCurrency(site.opening_balance)}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <TablePaginationBar
                totalItems={filteredSites.length}
                currentPage={safeCurrentPage}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
                onPageSizeChange={setPageSize}
                itemLabel="sites"
              />
            </>
          )}
        </div>
      </section>

      {/* CREATE MODAL */}
      {isCreateOpen && (
        <div className="um-modal-backdrop" onClick={() => !submitting && setIsCreateOpen(false)}>
          <div className="um-modal-dialog modal-wide" onClick={(e) => e.stopPropagation()} role="dialog">
            <div className="um-modal-header">
              <div className="um-modal-title-group">
                <div className="um-modal-icon-badge">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                    <polyline points="9 22 9 12 15 12 15 22" />
                  </svg>
                </div>
                <div>
                  <h3 className="um-modal-title">Create New Site</h3>
                  <p className="um-modal-desc">Add a site location for a client party</p>
                </div>
              </div>
              <button type="button" className="um-modal-close" onClick={() => !submitting && setIsCreateOpen(false)}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleCreateSite}>
              <div className="um-modal-body modal-grid-2">
                <div className="form-group full-width">
                  <label className="form-label" htmlFor="create-site-page-party">
                    Select Party <span className="text-danger">*</span>
                  </label>
                  <select
                    id="create-site-page-party"
                    className={`form-select ${siteFormErrors.party_id ? 'input-error' : ''}`}
                    value={siteForm.party_id}
                    onChange={(e) => setSiteForm({ ...siteForm, party_id: e.target.value })}
                  >
                    <option value="">-- Choose Party --</option>
                    {parties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.party_name} ({p.place || p.state})
                      </option>
                    ))}
                  </select>
                  {siteFormErrors.party_id && <span className="field-error-text">{siteFormErrors.party_id}</span>}
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="create-site-page-addr1">
                    Site Address (Line 1) <span className="text-danger">*</span>
                  </label>
                  <input
                    type="text"
                    id="create-site-page-addr1"
                    className={`form-input ${siteFormErrors.site_address1 ? 'input-error' : ''}`}
                    value={siteForm.site_address1}
                    onChange={(e) => setSiteForm({ ...siteForm, site_address1: e.target.value })}
                    placeholder="Building No, Street Name"
                  />
                  {siteFormErrors.site_address1 && <span className="field-error-text">{siteFormErrors.site_address1}</span>}
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="create-site-page-addr2">Address Line 2</label>
                  <input
                    type="text"
                    id="create-site-page-addr2"
                    className="form-input"
                    value={siteForm.site_address_line2}
                    onChange={(e) => setSiteForm({ ...siteForm, site_address_line2: e.target.value })}
                    placeholder="Area or Landmark Name"
                  />
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="create-site-page-place">
                    Place / City <span className="text-danger">*</span>
                  </label>
                  <input
                    type="text"
                    id="create-site-page-place"
                    className={`form-input ${siteFormErrors.place ? 'input-error' : ''}`}
                    value={siteForm.place}
                    onChange={(e) => setSiteForm({ ...siteForm, place: e.target.value })}
                    placeholder="City or town"
                  />
                  {siteFormErrors.place && <span className="field-error-text">{siteFormErrors.place}</span>}
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="create-site-page-state">
                    State <span className="text-danger">*</span>
                  </label>
                  <SearchableStateSelect
                    id="create-site-page-state"
                    name="state"
                    value={siteForm.state}
                    onChange={handleSiteStateChange}
                    className="form-input"
                    error={Boolean(siteFormErrors.state)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="create-site-page-pincode">Pincode</label>
                  <input
                    type="text"
                    id="create-site-page-pincode"
                    className={`form-input ${siteFormErrors.pincode ? 'input-error' : ''}`}
                    value={siteForm.pincode}
                    onChange={(e) => setSiteForm({ ...siteForm, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                    placeholder="6-digit pincode"
                    maxLength={6}
                  />
                  {siteFormErrors.pincode && <span className="field-error-text">{siteFormErrors.pincode}</span>}
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="create-site-page-balance">Opening Balance (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    id="create-site-page-balance"
                    className={`form-input ${siteFormErrors.opening_balance ? 'input-error' : ''}`}
                    value={siteForm.opening_balance}
                    onChange={(e) => setSiteForm({ ...siteForm, opening_balance: e.target.value })}
                    placeholder="0.00"
                  />
                  {siteFormErrors.opening_balance && <span className="field-error-text">{siteFormErrors.opening_balance}</span>}
                </div>

                <div className="form-group full-width">
                  <label className="form-label">Tax Configuration</label>
                  <div className="ps-radio-group">
                    <label className="ps-radio-label">
                      <input
                        type="radio"
                        name="tax_type"
                        value="none"
                        checked={siteForm.tax_type === 'none'}
                        onChange={(e) => setSiteForm({ ...siteForm, tax_type: e.target.value, sez: false })}
                      />
                      <span>None / Tax Exempt</span>
                    </label>
                    <label
                      className={`ps-radio-label ${!isIntraState ? 'ps-radio-disabled' : ''}`}
                      title={!isIntraState ? `Only available for intra-state transactions (${effectiveCompanyState})` : ''}
                    >
                      <input
                        type="radio"
                        name="tax_type"
                        value="sgst_cgst"
                        checked={siteForm.tax_type === 'sgst_cgst'}
                        disabled={!isIntraState}
                        onChange={(e) => setSiteForm({ ...siteForm, tax_type: e.target.value, sez: false })}
                      />
                      <span>SGST + CGST (Intra-state)</span>
                    </label>
                    <label
                      className={`ps-radio-label ${isIntraState ? 'ps-radio-disabled' : ''}`}
                      title={isIntraState ? `Only available for inter-state transactions (outside ${effectiveCompanyState})` : ''}
                    >
                      <input
                        type="radio"
                        name="tax_type"
                        value="igst"
                        checked={siteForm.tax_type === 'igst'}
                        disabled={isIntraState}
                        onChange={(e) => setSiteForm({ ...siteForm, tax_type: e.target.value })}
                      />
                      <span>IGST (Inter-state)</span>
                    </label>
                  </div>
                  {siteFormErrors.tax_type && (
                    <span className="field-error-text">{siteFormErrors.tax_type}</span>
                  )}
                  <span className="text-muted" style={{ fontSize: '0.75rem', marginTop: '4px', display: 'block' }}>
                    {isIntraState
                      ? `Intra-state transaction (Site state matches Company state: ${effectiveCompanyState})`
                      : `Inter-state transaction (Site state differs from Company state: ${effectiveCompanyState})`}
                  </span>
                </div>

                {/* Conditional Fields based on Tax Configuration */}
                {siteForm.tax_type !== 'none' && (
                  <div className="ps-tax-section-card full-width">
                    <div className="ps-tax-section-card-header">
                      <div className="ps-tax-section-card-title">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <rect x="2" y="4" width="20" height="16" rx="2" />
                          <path d="M7 15h0M2 9.5h20" />
                        </svg>
                        <span>Tax &amp; Shipping Details</span>
                      </div>
                      <span className={`ps-tax-badge-pill ${siteForm.tax_type === 'sgst_cgst' ? 'pill-intra' : 'pill-inter'}`}>
                        {siteForm.tax_type === 'sgst_cgst' ? 'Intra-state (SGST+CGST)' : 'Inter-state (IGST)'}
                      </span>
                    </div>

                    <div className="modal-grid-2">
                      <div className="form-group">
                        <label className="form-label" htmlFor="create-site-gst-rate">
                          GST Rate (%)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          max="100"
                          id="create-site-gst-rate"
                          className={`form-input ${siteFormErrors.gst_rate ? 'input-error' : ''}`}
                          placeholder="e.g. 18.00"
                          value={siteForm.gst_rate}
                          onChange={(e) => setSiteForm({ ...siteForm, gst_rate: e.target.value })}
                        />
                        {siteFormErrors.gst_rate && <span className="field-error-text">{siteFormErrors.gst_rate}</span>}
                      </div>

                      <div className="form-group">
                        <label className="form-label" htmlFor="create-site-ship-gstin">
                          Ship to GSTIN
                        </label>
                        <input
                          type="text"
                          id="create-site-ship-gstin"
                          maxLength={15}
                          className={`form-input ${siteFormErrors.ship_to_gstin ? 'input-error' : ''}`}
                          placeholder={`e.g. ${getGstinCodeByState(siteForm.state) || ''}AAAAA0000A1Z5`}
                          value={siteForm.ship_to_gstin}
                          onChange={(e) => handleShipToGstinChange(e.target.value)}
                        />
                        {siteFormErrors.ship_to_gstin && <span className="field-error-text">{siteFormErrors.ship_to_gstin}</span>}
                      </div>

                      {/* sez (Only when tax_type === 'igst') */}
                      {siteForm.tax_type === 'igst' && (
                        <div className="form-group full-width">
                          <label className="ps-sez-checkbox-card" htmlFor="create-site-sez">
                            <input
                              type="checkbox"
                              id="create-site-sez"
                              checked={Boolean(siteForm.sez)}
                              onChange={(e) => setSiteForm({ ...siteForm, sez: e.target.checked })}
                            />
                            <div className="ps-sez-text-wrap">
                              <span className="ps-sez-title">Special Economic Zone (SEZ)</span>
                              <span className="ps-sez-desc">Check if destination is an SEZ developer or unit (Zero-rated under IGST)</span>
                            </div>
                          </label>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Notes (Optional) */}
                <div className="form-group full-width" style={{ marginTop: 14 }}>
                  <label className="form-label" htmlFor="create-site-notes">
                    Notes <span className="text-muted" style={{ fontWeight: 400, fontSize: '0.8rem' }}>(Optional)</span>
                  </label>
                  <textarea
                    id="create-site-notes"
                    className="form-input"
                    style={{ height: '70px', padding: '8px 12px', resize: 'vertical' }}
                    placeholder="Additional site instructions or remarks..."
                    value={siteForm.notes || ''}
                    onChange={(e) => setSiteForm({ ...siteForm, notes: e.target.value })}
                  />
                </div>
              </div>

              <div className="um-modal-footer">
                <button type="button" className="btn-modal-cancel btn-secondary" onClick={() => setIsCreateOpen(false)} disabled={submitting}>
                  Cancel
                </button>
                <button type="submit" className="btn-modal-submit btn-primary" disabled={submitting}>
                  {submitting ? 'Creating Site...' : 'Create Site'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT MODAL */}
      {isEditOpen && activeSite && (
        <div className="um-modal-backdrop" onClick={() => !submitting && setIsEditOpen(false)}>
          <div className="um-modal-dialog modal-wide" onClick={(e) => e.stopPropagation()} role="dialog">
            <div className="um-modal-header">
              <div className="um-modal-title-group">
                <div className="um-modal-icon-badge">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                  </svg>
                </div>
                <div>
                  <h3 className="um-modal-title">Edit Site</h3>
                  <p className="um-modal-desc">Update operational site details</p>
                </div>
              </div>
              <button type="button" className="um-modal-close" onClick={() => !submitting && setIsEditOpen(false)}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleUpdateSite}>
              <div className="um-modal-body modal-grid-2">
                <div className="form-group full-width">
                  <label className="form-label" htmlFor="edit-site-page-party">
                    Client Party <span className="text-danger">*</span>
                  </label>
                  <select
                    id="edit-site-page-party"
                    className="form-select"
                    value={siteForm.party_id}
                    onChange={(e) => setSiteForm({ ...siteForm, party_id: e.target.value })}
                  >
                    {parties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.party_name} ({p.place || p.state})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="edit-site-page-addr1">
                    Site Address (Line 1) <span className="text-danger">*</span>
                  </label>
                  <input
                    type="text"
                    id="edit-site-page-addr1"
                    className={`form-input ${siteFormErrors.site_address1 ? 'input-error' : ''}`}
                    value={siteForm.site_address1}
                    onChange={(e) => setSiteForm({ ...siteForm, site_address1: e.target.value })}
                  />
                  {siteFormErrors.site_address1 && <span className="field-error-text">{siteFormErrors.site_address1}</span>}
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="edit-site-page-addr2">Address Line 2</label>
                  <input
                    type="text"
                    id="edit-site-page-addr2"
                    className="form-input"
                    value={siteForm.site_address_line2}
                    onChange={(e) => setSiteForm({ ...siteForm, site_address_line2: e.target.value })}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="edit-site-page-place">
                    Place / City <span className="text-danger">*</span>
                  </label>
                  <input
                    type="text"
                    id="edit-site-page-place"
                    className={`form-input ${siteFormErrors.place ? 'input-error' : ''}`}
                    value={siteForm.place}
                    onChange={(e) => setSiteForm({ ...siteForm, place: e.target.value })}
                  />
                  {siteFormErrors.place && <span className="field-error-text">{siteFormErrors.place}</span>}
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="edit-site-page-state">
                    State <span className="text-danger">*</span>
                  </label>
                  <SearchableStateSelect
                    id="edit-site-page-state"
                    name="state"
                    value={siteForm.state}
                    onChange={handleSiteStateChange}
                    className="form-input"
                    error={Boolean(siteFormErrors.state)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="edit-site-page-pincode">Pincode</label>
                  <input
                    type="text"
                    id="edit-site-page-pincode"
                    className={`form-input ${siteFormErrors.pincode ? 'input-error' : ''}`}
                    value={siteForm.pincode}
                    onChange={(e) => setSiteForm({ ...siteForm, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                    maxLength={6}
                  />
                  {siteFormErrors.pincode && <span className="field-error-text">{siteFormErrors.pincode}</span>}
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="edit-site-page-balance">Opening Balance (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    id="edit-site-page-balance"
                    className={`form-input ${siteFormErrors.opening_balance ? 'input-error' : ''}`}
                    value={siteForm.opening_balance}
                    onChange={(e) => setSiteForm({ ...siteForm, opening_balance: e.target.value })}
                  />
                  {siteFormErrors.opening_balance && <span className="field-error-text">{siteFormErrors.opening_balance}</span>}
                </div>

                <div className="form-group full-width">
                  <label className="form-label">Tax Configuration</label>
                  <div className="ps-radio-group">
                    <label className="ps-radio-label">
                      <input
                        type="radio"
                        name="edit_tax_type"
                        value="none"
                        checked={siteForm.tax_type === 'none'}
                        onChange={(e) => setSiteForm({ ...siteForm, tax_type: e.target.value, sez: false })}
                      />
                      <span>None / Tax Exempt</span>
                    </label>
                    <label
                      className={`ps-radio-label ${!isIntraState ? 'ps-radio-disabled' : ''}`}
                      title={!isIntraState ? `Only available for intra-state transactions (${effectiveCompanyState})` : ''}
                    >
                      <input
                        type="radio"
                        name="edit_tax_type"
                        value="sgst_cgst"
                        checked={siteForm.tax_type === 'sgst_cgst'}
                        disabled={!isIntraState}
                        onChange={(e) => setSiteForm({ ...siteForm, tax_type: e.target.value, sez: false })}
                      />
                      <span>SGST + CGST (Intra-state)</span>
                    </label>
                    <label
                      className={`ps-radio-label ${isIntraState ? 'ps-radio-disabled' : ''}`}
                      title={isIntraState ? `Only available for inter-state transactions (outside ${effectiveCompanyState})` : ''}
                    >
                      <input
                        type="radio"
                        name="edit_tax_type"
                        value="igst"
                        checked={siteForm.tax_type === 'igst'}
                        disabled={isIntraState}
                        onChange={(e) => setSiteForm({ ...siteForm, tax_type: e.target.value })}
                      />
                      <span>IGST (Inter-state)</span>
                    </label>
                  </div>
                  {siteFormErrors.tax_type && (
                    <span className="field-error-text">{siteFormErrors.tax_type}</span>
                  )}
                  <span className="text-muted" style={{ fontSize: '0.75rem', marginTop: '4px', display: 'block' }}>
                    {isIntraState
                      ? `Intra-state transaction (Site state matches Company state: ${effectiveCompanyState})`
                      : `Inter-state transaction (Site state differs from Company state: ${effectiveCompanyState})`}
                  </span>
                </div>

                {/* Conditional Fields based on Tax Configuration */}
                {siteForm.tax_type !== 'none' && (
                  <div className="ps-tax-section-card full-width">
                    <div className="ps-tax-section-card-header">
                      <div className="ps-tax-section-card-title">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <rect x="2" y="4" width="20" height="16" rx="2" />
                          <path d="M7 15h0M2 9.5h20" />
                        </svg>
                        <span>Tax &amp; Shipping Details</span>
                      </div>
                      <span className={`ps-tax-badge-pill ${siteForm.tax_type === 'sgst_cgst' ? 'pill-intra' : 'pill-inter'}`}>
                        {siteForm.tax_type === 'sgst_cgst' ? 'Intra-state (SGST+CGST)' : 'Inter-state (IGST)'}
                      </span>
                    </div>

                    <div className="modal-grid-2">
                      <div className="form-group">
                        <label className="form-label" htmlFor="edit-site-gst-rate">
                          GST Rate (%)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          max="100"
                          id="edit-site-gst-rate"
                          className={`form-input ${siteFormErrors.gst_rate ? 'input-error' : ''}`}
                          placeholder="e.g. 18.00"
                          value={siteForm.gst_rate}
                          onChange={(e) => setSiteForm({ ...siteForm, gst_rate: e.target.value })}
                        />
                        {siteFormErrors.gst_rate && <span className="field-error-text">{siteFormErrors.gst_rate}</span>}
                      </div>

                      <div className="form-group">
                        <label className="form-label" htmlFor="edit-site-ship-gstin">
                          Ship to GSTIN
                        </label>
                        <input
                          type="text"
                          id="edit-site-ship-gstin"
                          maxLength={15}
                          className={`form-input ${siteFormErrors.ship_to_gstin ? 'input-error' : ''}`}
                          placeholder={`e.g. ${getGstinCodeByState(siteForm.state) || ''}AAAAA0000A1Z5`}
                          value={siteForm.ship_to_gstin}
                          onChange={(e) => handleShipToGstinChange(e.target.value)}
                        />
                        {siteFormErrors.ship_to_gstin && <span className="field-error-text">{siteFormErrors.ship_to_gstin}</span>}
                      </div>

                      {/* sez (Only when tax_type === 'igst') */}
                      {siteForm.tax_type === 'igst' && (
                        <div className="form-group full-width">
                          <label className="ps-sez-checkbox-card" htmlFor="edit-site-sez">
                            <input
                              type="checkbox"
                              id="edit-site-sez"
                              checked={Boolean(siteForm.sez)}
                              onChange={(e) => setSiteForm({ ...siteForm, sez: e.target.checked })}
                            />
                            <div className="ps-sez-text-wrap">
                              <span className="ps-sez-title">Special Economic Zone (SEZ)</span>
                              <span className="ps-sez-desc">Check if destination is an SEZ developer or unit (Zero-rated under IGST)</span>
                            </div>
                          </label>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Notes (Optional) */}
                <div className="form-group full-width" style={{ marginTop: 14 }}>
                  <label className="form-label" htmlFor="edit-site-notes">
                    Notes <span className="text-muted" style={{ fontWeight: 400, fontSize: '0.8rem' }}>(Optional)</span>
                  </label>
                  <textarea
                    id="edit-site-notes"
                    className="form-input"
                    style={{ height: '70px', padding: '8px 12px', resize: 'vertical' }}
                    placeholder="Additional site instructions or remarks..."
                    value={siteForm.notes || ''}
                    onChange={(e) => setSiteForm({ ...siteForm, notes: e.target.value })}
                  />
                </div>
              </div>

              <div className="um-modal-footer">
                <button type="button" className="btn-modal-cancel btn-secondary" onClick={() => setIsEditOpen(false)} disabled={submitting}>
                  Cancel
                </button>
                <button type="submit" className="btn-modal-submit btn-primary" disabled={submitting}>
                  {submitting ? 'Updating Site...' : 'Update Site'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE MODAL */}
      {isDeleteOpen && activeSite && (
        <div className="um-modal-backdrop" onClick={() => !submitting && setIsDeleteOpen(false)}>
          <div className="um-modal-dialog modal-danger" onClick={(e) => e.stopPropagation()} role="dialog">
            <div className="um-modal-header">
              <div className="um-modal-title-group">
                <div className="um-modal-icon-badge" style={{ background: 'var(--rose-50)', color: 'var(--rose-600)' }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 6h18" />
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                  </svg>
                </div>
                <div>
                  <h3 className="um-modal-title">Delete Site</h3>
                  <p className="um-modal-desc">This action cannot be undone</p>
                </div>
              </div>
              <button type="button" className="um-modal-close" onClick={() => !submitting && setIsDeleteOpen(false)}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <div className="um-modal-body">
              <p>Are you sure you want to delete this site?</p>
              <div style={{ marginTop: 12, padding: '12px 14px', background: 'var(--slate-50)', borderRadius: 8, border: '1px solid var(--slate-200)' }}>
                <div><strong>Address:</strong> {activeSite.site_address1}</div>
                {activeSite.party_name && <div><strong>Party:</strong> {activeSite.party_name}</div>}
                <div><strong>Location:</strong> {activeSite.place || '—'}, {activeSite.state || ''}</div>
              </div>
            </div>

            <div className="um-modal-footer">
              <button type="button" className="btn-modal-cancel btn-secondary" onClick={() => setIsDeleteOpen(false)} disabled={submitting}>
                Cancel
              </button>
              <button type="button" className="btn-modal-delete btn-modal-danger btn-danger" onClick={handleDeleteSite} disabled={submitting}>
                {submitting ? 'Deleting Site...' : 'Delete Site'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VIEW MODAL */}
      {isViewOpen && activeSite && (
        <div className="um-modal-backdrop" onClick={() => setIsViewOpen(false)}>
          <div className="um-modal-dialog modal-wide" onClick={(e) => e.stopPropagation()} role="dialog">
            <div className="um-modal-header">
              <div className="um-modal-title-group">
                <div className="um-modal-icon-badge">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                </div>
                <div>
                  <h3 className="um-modal-title">Site Details</h3>
                  <p className="um-modal-desc">Overview of operational site configuration</p>
                </div>
              </div>
              <button type="button" className="um-modal-close" onClick={() => setIsViewOpen(false)}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <div className="um-modal-body">
              <div className="ps-view-grid">
                <div className="ps-view-item full-width">
                  <span className="ps-view-label">Client Party</span>
                  <span className="ps-view-val" style={{ fontWeight: 700, color: 'var(--primary-700)' }}>
                    {activeSite.party_name || '—'}
                  </span>
                </div>
                <div className="ps-view-item full-width">
                  <span className="ps-view-label">Site Address</span>
                  <span className="ps-view-val">
                    {activeSite.site_address1}
                    {activeSite.site_address_line2 ? `, ${activeSite.site_address_line2}` : ''}
                  </span>
                </div>
                <div className="ps-view-item">
                  <span className="ps-view-label">Place / City</span>
                  <span className="ps-view-val">{activeSite.place || '—'}</span>
                </div>
                <div className="ps-view-item">
                  <span className="ps-view-label">State</span>
                  <span className="ps-view-val">{activeSite.state || '—'}</span>
                </div>
                <div className="ps-view-item">
                  <span className="ps-view-label">Pincode</span>
                  <span className="ps-view-val">{activeSite.pincode || '—'}</span>
                </div>
                <div className="ps-view-item">
                  <span className="ps-view-label">Opening Balance</span>
                  <span className="ps-view-val">{formatCurrency(activeSite.opening_balance)}</span>
                </div>
                <div className="ps-view-item full-width">
                  <span className="ps-view-label">Tax Configuration</span>
                  <span className="ps-view-val">
                    {activeSite.SGST_CGST
                      ? 'SGST + CGST Applicable (Intra-state)'
                      : activeSite.IGST
                      ? 'IGST Applicable (Inter-state)'
                      : 'Exempt / No Tax'}
                  </span>
                </div>

                {/* Display applicable saved values for Tax and Shipping */}
                {(activeSite.SGST_CGST || activeSite.IGST) && (
                  <>
                    <div className="ps-view-item">
                      <span className="ps-view-label">GST Rate</span>
                      <span className="ps-view-val" style={{ fontWeight: 600 }}>
                        {activeSite.gst_rate !== null && activeSite.gst_rate !== undefined
                          ? `${activeSite.gst_rate}%`
                          : '—'}
                      </span>
                    </div>

                    <div className="ps-view-item">
                      <span className="ps-view-label">Ship to GSTIN</span>
                      <span className="ps-view-val" style={{ fontFamily: 'monospace', fontWeight: 600 }}>
                        {activeSite.ship_to_gstin || '—'}
                      </span>
                    </div>

                    {Boolean(activeSite.IGST) && (
                      <div className="ps-view-item full-width">
                        <span className="ps-view-label">SEZ Status</span>
                        <span className="ps-view-val">
                          {activeSite.sez ? (
                            <span className="ps-tax-badge-pill pill-inter" style={{ fontSize: '0.8rem', padding: '3px 10px' }}>
                              ✓ SEZ Developer / Unit (Zero-rated Supply)
                            </span>
                          ) : (
                            'No (Regular IGST Supply)'
                          )}
                        </span>
                      </div>
                    )}
                  </>
                )}
                {activeSite.notes && (
                  <div className="ps-view-item full-width">
                    <span className="ps-view-label">Notes</span>
                    <span className="ps-view-val" style={{ whiteSpace: 'pre-wrap' }}>
                      {activeSite.notes}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="um-modal-footer">
              <button type="button" className="btn-modal-cancel btn-secondary" onClick={() => setIsViewOpen(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
