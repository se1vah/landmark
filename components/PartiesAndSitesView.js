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

export default function PartiesAndSitesView() {
  const { canCreate, canEdit, canDelete } = usePermissions();
  // ==========================================
  // STATE: PARTIES
  // ==========================================
  const [parties, setParties] = useState([]);
  const [partiesLoading, setPartiesLoading] = useState(true);
  const [partiesSearch, setPartiesSearch] = useState('');
  const [partiesPage, setPartiesPage] = useState(1);
  const [partiesPageSize, setPartiesPageSize] = useState(25);
  const [selectedParty, setSelectedParty] = useState(null);

  // ==========================================
  // STATE: SITES
  // ==========================================
  const [sites, setSites] = useState([]);
  const [sitesLoading, setSitesLoading] = useState(false);
  const [sitesSearch, setSitesSearch] = useState('');
  const [sitesPage, setSitesPage] = useState(1);
  const [sitesPageSize, setSitesPageSize] = useState(25);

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
  // STATE: PARTY MODALS
  // ==========================================
  const [isCreatePartyOpen, setIsCreatePartyOpen] = useState(false);
  const [isEditPartyOpen, setIsEditPartyOpen] = useState(false);
  const [isDeletePartyOpen, setIsDeletePartyOpen] = useState(false);
  const [isViewPartyOpen, setIsViewPartyOpen] = useState(false);
  const [activeParty, setActiveParty] = useState(null); // For edit/view/delete

  const initialPartyForm = {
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

  const [partyForm, setPartyForm] = useState(initialPartyForm);
  const [partyFormErrors, setPartyFormErrors] = useState({});
  const [partySubmitting, setPartySubmitting] = useState(false);

  // ==========================================
  // STATE: SITE MODALS
  // ==========================================
  const [isCreateSiteOpen, setIsCreateSiteOpen] = useState(false);
  const [isEditSiteOpen, setIsEditSiteOpen] = useState(false);
  const [isDeleteSiteOpen, setIsDeleteSiteOpen] = useState(false);
  const [isViewSiteOpen, setIsViewSiteOpen] = useState(false);
  const [activeSite, setActiveSite] = useState(null); // For edit/view/delete

  const initialSiteForm = {
    site_address1: '',
    site_address_line2: '',
    place: '',
    state: 'Tamil Nadu',
    pincode: '',
    opening_balance: '0.00',
    tax_type: 'none', // 'none' | 'sgst_cgst' | 'igst'
    gst_rate: '',
    ship_to_gstin: '',
    notes: '',
    sez: false,
  };

  const [siteForm, setSiteForm] = useState(initialSiteForm);
  const [siteFormErrors, setSiteFormErrors] = useState({});
  const [siteSubmitting, setSiteSubmitting] = useState(false);
  const [companyState, setCompanyState] = useState('');

  const normalizeState = (st) => (st ? String(st).trim().toLowerCase() : '');
  const effectiveCompanyState = resolveIndianState(companyState);
  const isIntraState = normalizeState(siteForm.state) === normalizeState(effectiveCompanyState);

  // Dynamic Party GSTIN change handler with auto state selection and validation
  const handlePartyGstinChange = (value) => {
    const upper = value.toUpperCase();
    let autoState = null;
    let newErrors = { ...partyFormErrors };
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

    setPartyForm((prev) => {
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

    setPartyFormErrors(newErrors);
  };

  // Dynamic Party State change handler with GSTIN mismatch validation
  const handlePartyStateChange = (newState) => {
    let newErrors = { ...partyFormErrors };
    delete newErrors.gst_number;
    if (partyForm.gst_number && newState) {
      const valRes = validateGstinStateCode(partyForm.gst_number, newState);
      if (!valRes.isValid && valRes.error) {
        newErrors.gst_number = valRes.error;
      }
    }
    setPartyForm((prev) => ({
      ...prev,
      state: newState,
    }));
    setPartyFormErrors(newErrors);
  };

  // Dynamically update site state, auto-reset tax configuration, and validate GSTIN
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
  const handleSiteShipToGstinChange = (value) => {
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
        // Pre-populate party and site create form state based on the user's company state
        setPartyForm((prev) => ({
          ...prev,
          state: prev.state && prev.state !== 'Tamil Nadu' && prev.state !== raw ? prev.state : resolved,
        }));
        setSiteForm((prev) => ({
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
  // DATA FETCHING: PARTIES
  // ==========================================
  const fetchParties = useCallback(async (preserveSelectedId = null) => {
    try {
      setPartiesLoading(true);
      const res = await fetch('/api/parties?type=Party');
      const data = await res.json();
      if (data.success && Array.isArray(data.parties)) {
        setParties(data.parties);
        if (data.company_state) {
          const resolved = resolveIndianState(data.company_state);
          setCompanyState(resolved);
          setPartyForm((prev) => ({
            ...prev,
            state: prev.state && prev.state !== 'Tamil Nadu' && prev.state !== data.company_state ? prev.state : resolved,
          }));
          setSiteForm((prev) => ({
            ...prev,
            state: prev.state && prev.state !== 'Tamil Nadu' && prev.state !== data.company_state ? prev.state : resolved,
          }));
        }

        // Manage selected party state
        if (preserveSelectedId) {
          const matched = data.parties.find((p) => p.id === preserveSelectedId);
          if (matched) {
            setSelectedParty(matched);
            return;
          }
        }

        setSelectedParty((prev) => {
          if (prev) {
            const stillExists = data.parties.find((p) => p.id === prev.id);
            if (stillExists) return stillExists;
          }
          return data.parties.length > 0 ? data.parties[0] : null;
        });
      } else {
        showToast(data.message || 'Failed to load parties.', 'error');
      }
    } catch (err) {
      console.error('Failed to fetch parties:', err);
      showToast('Network error while loading parties.', 'error');
    } finally {
      setPartiesLoading(false);
    }
  }, []);

  // ==========================================
  // DATA FETCHING: SITES
  // ==========================================
  const fetchSites = useCallback(async (partyId) => {
    if (!partyId) {
      setSites([]);
      return;
    }
    try {
      setSitesLoading(true);
      const res = await fetch(`/api/sites?party_id=${partyId}`);
      const data = await res.json();
      if (data.success && Array.isArray(data.sites)) {
        setSites(data.sites);
        if (data.company_state) {
          const resolved = resolveIndianState(data.company_state);
          setCompanyState(resolved);
          setPartyForm((prev) => ({
            ...prev,
            state: prev.state && prev.state !== 'Tamil Nadu' && prev.state !== data.company_state ? prev.state : resolved,
          }));
          setSiteForm((prev) => ({
            ...prev,
            state: prev.state && prev.state !== 'Tamil Nadu' && prev.state !== data.company_state ? prev.state : resolved,
          }));
        }
      } else {
        showToast(data.message || 'Failed to load sites.', 'error');
        setSites([]);
      }
    } catch (err) {
      console.error('Failed to fetch sites:', err);
      showToast('Network error while loading sites.', 'error');
      setSites([]);
    } finally {
      setSitesLoading(false);
    }
  }, []);

  // Initial load
  useEffect(() => {
    fetchParties();
  }, [fetchParties]);

  // When selectedParty changes, load sites for that party
  useEffect(() => {
    if (selectedParty?.id) {
      fetchSites(selectedParty.id);
    } else {
      setSites([]);
    }
  }, [selectedParty?.id, fetchSites]);

  // ==========================================
  // FILTERED LISTS
  // ==========================================
  const filteredParties = useMemo(() => {
    if (!partiesSearch.trim()) return parties;
    const q = partiesSearch.toLowerCase().trim();
    return parties.filter((p) => {
      const name = (p.party_name || '').toLowerCase();
      const mobile = (p.mobile || '').toLowerCase();
      const addr1 = (p.address_line1 || '').toLowerCase();
      const addr2 = (p.address_line2 || '').toLowerCase();
      const place = (p.place || '').toLowerCase();
      const state = (p.state || '').toLowerCase();
      const gst = (p.gst_number || '').toLowerCase();
      const pan = (p.pan_number || '').toLowerCase();
      const pincode = (p.pincode || '').toLowerCase();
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
  }, [parties, partiesSearch]);

  useEffect(() => {
    setPartiesPage(1);
  }, [partiesSearch, partiesPageSize]);

  const partiesTotalPages = Math.max(1, Math.ceil(filteredParties.length / partiesPageSize));
  const safePartiesPage = Math.min(partiesPage, partiesTotalPages);
  const paginatedParties = useMemo(() => {
    const start = (safePartiesPage - 1) * partiesPageSize;
    return filteredParties.slice(start, start + partiesPageSize);
  }, [filteredParties, safePartiesPage, partiesPageSize]);

  // Keyboard navigation (Up/Down Arrow) for selected row in Parties table
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      if (!selectedParty?.id || filteredParties.length === 0) return;

      const isAnyModalOpen =
        isCreatePartyOpen ||
        isEditPartyOpen ||
        isDeletePartyOpen ||
        isViewPartyOpen ||
        isCreateSiteOpen ||
        isEditSiteOpen ||
        isDeleteSiteOpen ||
        isViewSiteOpen;
      if (isAnyModalOpen) return;

      const activeEl = document.activeElement;
      const tag = activeEl?.tagName?.toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || activeEl?.isContentEditable) {
        return;
      }

      const currentIndex = filteredParties.findIndex((p) => p.id === selectedParty.id);
      if (currentIndex === -1) return;

      const nextIndex =
        e.key === 'ArrowDown'
          ? Math.min(filteredParties.length - 1, currentIndex + 1)
          : Math.max(0, currentIndex - 1);

      e.preventDefault();
      if (nextIndex === currentIndex) return;

      const nextParty = filteredParties[nextIndex];
      setSelectedParty(nextParty);

      const nextRowEl = document.getElementById(`party-row-${nextParty.id}`);
      if (nextRowEl && typeof nextRowEl.scrollIntoView === 'function') {
        nextRowEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    selectedParty?.id,
    filteredParties,
    isCreatePartyOpen,
    isEditPartyOpen,
    isDeletePartyOpen,
    isViewPartyOpen,
    isCreateSiteOpen,
    isEditSiteOpen,
    isDeleteSiteOpen,
    isViewSiteOpen,
  ]);

  const filteredSites = useMemo(() => {
    if (!sitesSearch.trim()) return sites;
    const q = sitesSearch.toLowerCase().trim();
    return sites.filter((s) => {
      const addr1 = (s.site_address1 || '').toLowerCase();
      const addr2 = (s.site_address_line2 || '').toLowerCase();
      const place = (s.place || '').toLowerCase();
      const state = (s.state || '').toLowerCase();
      const pincode = (s.pincode || '').toLowerCase();
      const gstin = (s.ship_to_gstin || '').toLowerCase();
      const notes = (s.notes || '').toLowerCase();
      return (
        addr1.includes(q) ||
        addr2.includes(q) ||
        place.includes(q) ||
        state.includes(q) ||
        pincode.includes(q) ||
        gstin.includes(q) ||
        notes.includes(q)
      );
    });
  }, [sites, sitesSearch]);

  useEffect(() => {
    setSitesPage(1);
  }, [sitesSearch, sitesPageSize, selectedParty?.id]);

  const sitesTotalPages = Math.max(1, Math.ceil(filteredSites.length / sitesPageSize));
  const safeSitesPage = Math.min(sitesPage, sitesTotalPages);
  const paginatedSites = useMemo(() => {
    const start = (safeSitesPage - 1) * sitesPageSize;
    return filteredSites.slice(start, start + sitesPageSize);
  }, [filteredSites, safeSitesPage, sitesPageSize]);

  // ==========================================
  // PARTY VALIDATION
  // ==========================================
  const validatePartyForm = (form) => {
    const errors = {};
    if (!form.party_name?.trim()) {
      errors.party_name = 'Party Name is required.';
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
        errors.gst_number = 'GST Number is required for Registered parties.';
      } else if (form.gst_number.trim().length > 15) {
        errors.gst_number = 'GST Number cannot exceed 15 characters.';
      }

      if (!form.pan_number?.trim()) {
        errors.pan_number = 'PAN Number is required for Registered parties.';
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
  // SITE VALIDATION
  // ==========================================
  const validateSiteForm = (form) => {
    const errors = {};
    if (!form.site_address1?.trim()) {
      errors.site_address1 = 'Site Address (Line 1) is required.';
    }

    if (form.pincode?.trim()) {
      if (!/^\d{6}$/.test(form.pincode.trim())) {
        errors.pincode = 'Pincode must be exactly 6 digits.';
      }
    }

    if (form.opening_balance !== '' && form.opening_balance !== undefined) {
      if (isNaN(parseFloat(form.opening_balance))) {
        errors.opening_balance = 'Opening balance must be a valid number.';
      }
    }

    // Exact GSTIN State Code matching validation for ship_to_gstin
    if (form.ship_to_gstin?.trim()) {
      if (form.ship_to_gstin.trim().length > 15) {
        errors.ship_to_gstin = 'Ship to GSTIN cannot exceed 15 characters.';
      } else {
        const gstinVal = validateGstinStateCode(form.ship_to_gstin, form.state);
        if (!gstinVal.isValid && gstinVal.error) {
          errors.ship_to_gstin = gstinVal.error;
        }
      }
    }

    // Conditional tax validation
    if (form.tax_type !== 'none') {
      const isIntra = normalizeState(form.state) === normalizeState(effectiveCompanyState);
      if (isIntra && form.tax_type === 'igst') {
        errors.tax_type = 'IGST (Inter-state) cannot be selected when Site State matches Company State.';
      } else if (!isIntra && form.tax_type === 'sgst_cgst') {
        errors.tax_type = 'SGST + CGST (Intra-state) cannot be selected when Site State differs from Company State.';
      }

      if (form.gst_rate !== '' && form.gst_rate !== null && form.gst_rate !== undefined) {
        const rate = parseFloat(form.gst_rate);
        if (isNaN(rate) || rate < 0 || rate > 100) {
          errors.gst_rate = 'GST Rate must be a valid percentage between 0 and 100.';
        }
      }
    }

    return errors;
  };

  // ==========================================
  // PARTY ACTIONS: CREATE
  // ==========================================
  const handleOpenCreateParty = () => {
    if (!canCreate) return;
    const defaultState = resolveIndianState(companyState);
    setPartyForm({
      ...initialPartyForm,
      state: defaultState,
    });
    setPartyFormErrors({});
    setIsCreatePartyOpen(true);
  };

  const handleCreatePartySubmit = async (e) => {
    e.preventDefault();
    const errors = validatePartyForm(partyForm);
    if (Object.keys(errors).length > 0) {
      setPartyFormErrors(errors);
      return;
    }

    setPartySubmitting(true);
    setPartyFormErrors({});

    try {
      const res = await fetch('/api/parties', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...partyForm, type: 'Party' }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        setPartyFormErrors({ general: data.message || 'Failed to create party.' });
        showToast(data.message || 'Failed to create party.', 'error');
        return;
      }

      setIsCreatePartyOpen(false);
      setPartyForm({
        ...initialPartyForm,
        state: resolveIndianState(companyState),
      });

      // Refresh and auto-select new party
      await fetchParties(data.party?.id);
    } catch (err) {
      console.error('Error creating party:', err);
      setPartyFormErrors({ general: 'A network error occurred. Please try again.' });
      showToast('Network error while creating party.', 'error');
    } finally {
      setPartySubmitting(false);
    }
  };

  // ==========================================
  // PARTY ACTIONS: EDIT
  // ==========================================
  const handleOpenEditParty = (party) => {
    if (!canEdit) return;
    setActiveParty(party);
    setPartyForm({
      party_name: party.party_name || '',
      mobile: party.mobile || '',
      gst_registration_type: party.gst_registration_type || 'Unregistered',
      gst_number: party.gst_number || '',
      pan_number: party.pan_number || '',
      address_line1: party.address_line1 || '',
      address_line2: party.address_line2 || '',
      place: party.place || '',
      state: resolveIndianState(party.state || effectiveCompanyState),
      pincode: party.pincode || '',
    });
    setPartyFormErrors({});
    setIsEditPartyOpen(true);
  };

  const handleEditPartySubmit = async (e) => {
    e.preventDefault();
    if (!activeParty) return;

    const errors = validatePartyForm(partyForm);
    if (Object.keys(errors).length > 0) {
      setPartyFormErrors(errors);
      return;
    }

    setPartySubmitting(true);
    setPartyFormErrors({});

    try {
      const res = await fetch(`/api/parties/${activeParty.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...partyForm, type: 'Party' }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        setPartyFormErrors({ general: data.message || 'Failed to update party.' });
        showToast(data.message || 'Failed to update party.', 'error');
        return;
      }

      setIsEditPartyOpen(false);

      // Update in state & refresh
      await fetchParties(activeParty.id);
    } catch (err) {
      console.error('Error updating party:', err);
      setPartyFormErrors({ general: 'A network error occurred. Please try again.' });
      showToast('Network error while updating party.', 'error');
    } finally {
      setPartySubmitting(false);
    }
  };

  // ==========================================
  // PARTY ACTIONS: DELETE
  // ==========================================
  const handleOpenDeleteParty = (party) => {
    if (!canDelete) return;
    setActiveParty(party);
    setIsDeletePartyOpen(true);
  };

  const handleDeletePartyConfirm = async () => {
    if (!activeParty) return;

    setPartySubmitting(true);
    try {
      const res = await fetch(`/api/parties/${activeParty.id}`, {
        method: 'DELETE',
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        showToast(data.message || 'Failed to delete party.', 'error');
        return;
      }

      setIsDeletePartyOpen(false);
      setActiveParty(null);

      // If the deleted party was selected, reset selection
      if (selectedParty?.id === activeParty.id) {
        setSelectedParty(null);
        setSites([]);
      }

      await fetchParties();
    } catch (err) {
      console.error('Error deleting party:', err);
      showToast('Network error while deleting party.', 'error');
    } finally {
      setPartySubmitting(false);
    }
  };

  // ==========================================
  // PARTY ACTIONS: VIEW
  // ==========================================
  const handleOpenViewParty = (party) => {
    setActiveParty(party);
    setIsViewPartyOpen(true);
  };

  // ==========================================
  // SITE ACTIONS: CREATE
  // ==========================================
  const handleOpenCreateSite = () => {
    if (!canCreate) return;
    if (!selectedParty) {
      showToast('Please select a party first before creating a site.', 'error');
      return;
    }
    const defaultState = resolveIndianState(companyState);
    setSiteForm({
      ...initialSiteForm,
      state: defaultState,
    });
    setSiteFormErrors({});
    setIsCreateSiteOpen(true);
  };

  const handleCreateSiteSubmit = async (e) => {
    e.preventDefault();
    if (!selectedParty) return;

    const errors = validateSiteForm(siteForm);
    if (Object.keys(errors).length > 0) {
      setSiteFormErrors(errors);
      return;
    }

    setSiteSubmitting(true);
    setSiteFormErrors({});

    try {
      const payload = {
        ...siteForm,
        party_id: selectedParty.id,
      };

      const res = await fetch('/api/sites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        setSiteFormErrors({ general: data.message || 'Failed to create site.' });
        showToast(data.message || 'Failed to create site.', 'error');
        return;
      }

      setIsCreateSiteOpen(false);
      setSiteForm({
        ...initialSiteForm,
        state: resolveIndianState(companyState),
      });

      // Refresh sites and parties (to update sites_count badge)
      await fetchSites(selectedParty.id);
      await fetchParties(selectedParty.id);
    } catch (err) {
      console.error('Error creating site:', err);
      setSiteFormErrors({ general: 'A network error occurred. Please try again.' });
      showToast('Network error while creating site.', 'error');
    } finally {
      setSiteSubmitting(false);
    }
  };

  // ==========================================
  // SITE ACTIONS: EDIT
  // ==========================================
  const handleOpenEditSite = (site) => {
    if (!canEdit) return;
    setActiveSite(site);

    let taxType = 'none';
    if (site.SGST_CGST) taxType = 'sgst_cgst';
    else if (site.IGST) taxType = 'igst';

    setSiteForm({
      site_address1: site.site_address1 || '',
      site_address_line2: site.site_address_line2 || '',
      place: site.place || '',
      state: resolveIndianState(site.state || effectiveCompanyState),
      pincode: site.pincode || '',
      opening_balance: site.opening_balance !== null ? String(site.opening_balance) : '0.00',
      tax_type: taxType,
      gst_rate: site.gst_rate !== null && site.gst_rate !== undefined ? String(site.gst_rate) : '',
      ship_to_gstin: site.ship_to_gstin || '',
      notes: site.notes || '',
      sez: Boolean(site.sez),
    });
    setSiteFormErrors({});
    setIsEditSiteOpen(true);
  };

  const handleEditSiteSubmit = async (e) => {
    e.preventDefault();
    if (!activeSite) return;

    const errors = validateSiteForm(siteForm);
    if (Object.keys(errors).length > 0) {
      setSiteFormErrors(errors);
      return;
    }

    setSiteSubmitting(true);
    setSiteFormErrors({});

    try {
      const res = await fetch(`/api/sites/${activeSite.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(siteForm),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        setSiteFormErrors({ general: data.message || 'Failed to update site.' });
        showToast(data.message || 'Failed to update site.', 'error');
        return;
      }

      setIsEditSiteOpen(false);

      if (selectedParty?.id) {
        await fetchSites(selectedParty.id);
      }
    } catch (err) {
      console.error('Error updating site:', err);
      setSiteFormErrors({ general: 'A network error occurred. Please try again.' });
      showToast('Network error while updating site.', 'error');
    } finally {
      setSiteSubmitting(false);
    }
  };

  // ==========================================
  // SITE ACTIONS: DELETE
  // ==========================================
  const handleOpenDeleteSite = (site) => {
    if (!canDelete) return;
    setActiveSite(site);
    setIsDeleteSiteOpen(true);
  };

  const handleDeleteSiteConfirm = async () => {
    if (!activeSite) return;

    setSiteSubmitting(true);
    try {
      const res = await fetch(`/api/sites/${activeSite.id}`, {
        method: 'DELETE',
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        showToast(data.message || 'Failed to delete site.', 'error');
        return;
      }

      setIsDeleteSiteOpen(false);
      setActiveSite(null);

      if (selectedParty?.id) {
        await fetchSites(selectedParty.id);
        await fetchParties(selectedParty.id);
      }
    } catch (err) {
      console.error('Error deleting site:', err);
      showToast('Network error while deleting site.', 'error');
    } finally {
      setSiteSubmitting(false);
    }
  };

  // ==========================================
  // SITE ACTIONS: VIEW
  // ==========================================
  const handleOpenViewSite = (site) => {
    setActiveSite(site);
    setIsViewSiteOpen(true);
  };

  // Formatting helpers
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

      {/* 1. PARTIES SECTION */}
      <section className="ps-table-section" aria-labelledby="parties-heading">
        <div className="ps-section-top-block" style={{ gap: 8 }}>
          <div className="saas-page-header">
            <div className="saas-page-header-left">
              <div className="ps-title-row">
                <div className="ps-icon-badge" style={{ background: '#eff6ff', color: '#1d63eb' }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                </div>
                <h2 id="parties-heading" className="ps-section-title">
                  <span>Parties</span>
                  <span className="saas-count-pill">{parties.length}</span>
                </h2>
              </div>

              <p className="ps-instruction-text">
                Select a party row below to view and manage its corresponding sites.
              </p>
            </div>

            {canCreate && (
              <button
                type="button"
                className="btn-primary ps-action-btn"
                onClick={handleOpenCreateParty}
                id="create-party-btn"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                <span>Create Party</span>
              </button>
            )}
          </div>

          {/* Search + Reset */}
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
                placeholder="Search Parties (Name, Mobile, Place, GST)..."
                value={partiesSearch}
                onChange={(e) => setPartiesSearch(e.target.value)}
                aria-label="Search Parties"
                id="parties-search-input"
              />
              {partiesSearch && (
                <button
                  type="button"
                  className="um-search-clear-btn"
                  onClick={() => setPartiesSearch('')}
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
              onClick={() => setPartiesSearch('')}
              disabled={!partiesSearch}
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

        {/* Parties Table Card */}
        <div className="ps-fixed-table-card">
          {partiesLoading ? (
            <div className="um-loading-state">
              <div className="spinner spinner-primary" style={{ width: 28, height: 28 }} />
              <span>Loading parties...</span>
            </div>
          ) : filteredParties.length === 0 ? (
            <div className="um-empty-state">
              <div className="um-empty-icon-wrap">
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                </svg>
              </div>
              <h3 className="um-empty-title">
                {partiesSearch ? 'No parties match your search' : 'No parties created yet'}
              </h3>
              <p className="um-empty-desc">
                {partiesSearch
                  ? `No party records matching "${partiesSearch}". Try a different keyword.`
                  : 'Start by creating your first client party using the "Create Party" button above.'}
              </p>
              {!partiesSearch && canCreate && (
                <button type="button" className="btn-primary" onClick={handleOpenCreateParty}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                  <span>Create Your First Party</span>
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="saas-desktop-table-wrap">
                <div className="ps-table-scroll-container">
                  <table className="um-table" id="parties-data-table">
                    <thead>
                      <tr>
                        <th style={{ width: 44, textAlign: 'center' }}>Select</th>
                        <th>Party Name</th>
                        <th>Mobile</th>
                        <th style={{ minWidth: 180 }}>Address</th>
                        <th>GST / PAN</th>
                        <th>Sites</th>
                        <th style={{ textAlign: 'right', minWidth: 120 }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedParties.map((party) => {
                        const isSelected = selectedParty?.id === party.id;
                        return (
                          <tr
                            key={party.id}
                            className={`ps-table-row ${isSelected ? 'ps-row-selected' : ''}`}
                            onClick={() => setSelectedParty(party)}
                            style={{ cursor: 'pointer' }}
                            id={`party-row-${party.id}`}
                            aria-selected={isSelected}
                          >
                            <td style={{ textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                className={`ps-select-btn ${isSelected ? 'active' : ''}`}
                                onClick={() => setSelectedParty(party)}
                                title={isSelected ? 'Selected Party' : 'Click to select this party and view its sites'}
                                aria-label={`Select party ${party.party_name}`}
                              >
                                <span className="ps-select-dot" />
                              </button>
                            </td>

                            <td>
                              <div className="ps-name-cell">
                                <span className="ps-party-name">{party.party_name}</span>
                                <div className="ps-badge-group">
                                  <span
                                    className={`ps-tag ${party.gst_registration_type === 'Register' ? 'tag-registered' : 'tag-unregistered'
                                      }`}
                                  >
                                    {party.gst_registration_type === 'Register' ? 'Registered' : 'Unregistered'}
                                  </span>
                                  {isSelected && <span className="ps-active-chip">Active Party</span>}
                                </div>
                              </div>
                            </td>

                            <td>
                              <span className="ps-info-text">
                                {party.mobile ? (
                                  <span className="um-contact-cell">
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="um-cell-icon">
                                      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                                    </svg>
                                    {party.mobile}
                                  </span>
                                ) : (
                                  <span className="text-muted">—</span>
                                )}
                              </span>
                            </td>

                            <td>
                              {(() => {
                                const formattedAddress = formatFullAddress(party);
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
                                {party.gst_number ? (
                                  <span className="ps-gst-code" title="GST Number">
                                    <strong>GST:</strong> {party.gst_number}
                                  </span>
                                ) : null}
                                {party.pan_number ? (
                                  <span className="ps-pan-code" title="PAN Number">
                                    <strong>PAN:</strong> {party.pan_number}
                                  </span>
                                ) : null}
                                {!party.gst_number && !party.pan_number && (
                                  <span className="text-muted">—</span>
                                )}
                              </div>
                            </td>

                            <td>
                              <span
                                className="ps-sites-badge"
                                title={`This party has ${party.sites_count || 0} associated site(s)`}
                              >
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                                  <polyline points="9 22 9 12 15 12 15 22" />
                                </svg>
                                <span>{party.sites_count || 0} Site{party.sites_count === 1 ? '' : 's'}</span>
                              </span>
                            </td>

                            <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                              <div className="um-actions-cell" style={{ justifyContent: 'flex-end' }}>
                                <button
                                  type="button"
                                  className="um-action-btn view-btn"
                                  title={`View ${party.party_name}`}
                                  onClick={() => handleOpenViewParty(party)}
                                  id={`view-party-${party.id}`}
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
                                    title={`Edit ${party.party_name}`}
                                    onClick={() => handleOpenEditParty(party)}
                                    id={`edit-party-${party.id}`}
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
                                    title={`Delete ${party.party_name}`}
                                    onClick={() => handleOpenDeleteParty(party)}
                                    id={`delete-party-${party.id}`}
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

              {/* Mobile Card List for Parties */}
              <div className="saas-mobile-cards-list">
                {paginatedParties.map((party) => {
                  const isSelected = selectedParty?.id === party.id;
                  const formattedAddress = formatFullAddress(party);
                  return (
                    <div
                      key={`mobile-party-${party.id}`}
                      className="saas-mobile-card"
                      onClick={() => setSelectedParty(party)}
                      style={{
                        cursor: 'pointer',
                        borderColor: isSelected ? '#2563eb' : undefined,
                        background: isSelected ? '#f8fbff' : '#ffffff',
                      }}
                    >
                      <div className="saas-mobile-card-top">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span className="saas-mobile-id-badge">
                            {party.party_name}
                          </span>
                          <span
                            className={`ps-tag ${party.gst_registration_type === 'Register' ? 'tag-registered' : 'tag-unregistered'}`}
                          >
                            {party.gst_registration_type === 'Register' ? 'Registered' : 'Unregistered'}
                          </span>
                          {isSelected && <span className="ps-active-chip">Active</span>}
                        </div>

                        <div className="saas-mobile-card-actions" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            className="um-action-btn view-btn"
                            title={`View ${party.party_name}`}
                            onClick={() => handleOpenViewParty(party)}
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
                              title={`Edit ${party.party_name}`}
                              onClick={() => handleOpenEditParty(party)}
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
                              title={`Delete ${party.party_name}`}
                              onClick={() => handleOpenDeleteParty(party)}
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
                        {party.mobile && (
                          <div className="saas-mobile-card-line">
                            <svg className="saas-mobile-card-line-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                            </svg>
                            <span>{party.mobile}</span>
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
                        <div className="saas-mobile-card-footer">
                          <span style={{ fontSize: '0.76rem', color: '#64748b' }}>
                            {party.gst_number ? `GST: ${party.gst_number}` : party.pan_number ? `PAN: ${party.pan_number}` : 'Tap card to view sites'}
                          </span>
                          <span className="saas-inline-pill">
                            {party.sites_count || 0} Site{party.sites_count === 1 ? '' : 's'}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <TablePaginationBar
                totalItems={filteredParties.length}
                currentPage={safePartiesPage}
                pageSize={partiesPageSize}
                onPageChange={setPartiesPage}
                onPageSizeChange={setPartiesPageSize}
                itemLabel="parties"
              />
            </>
          )}
        </div>
      </section>

      {/* ========================================================================= */}
      {/* 2. SITES SECTION                                                          */}
      {/* ========================================================================= */}
      <section className="ps-table-section ps-sites-section" aria-labelledby="sites-heading">
        <div className="ps-section-top-block" style={{ gap: 8 }}>
          <div className="saas-page-header">
            <div className="saas-page-header-left">
              <div className="ps-title-row">
                <div className="ps-icon-badge badge-sites">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                    <polyline points="9 22 9 12 15 12 15 22" />
                  </svg>
                </div>
                <h2 id="sites-heading" className="ps-section-title">
                  {selectedParty ? (
                    <>
                      <span>Sites For: {selectedParty.party_name}</span>
                      <span className="saas-count-pill">{sites.length}</span>
                    </>
                  ) : (
                    <>
                      <span>Sites</span>
                      <span className="saas-count-pill">0</span>
                    </>
                  )}
                </h2>
              </div>
            </div>

            {canCreate && (
              <button
                type="button"
                className="btn-primary ps-action-btn"
                onClick={handleOpenCreateSite}
                disabled={!selectedParty}
                title={selectedParty ? `Create new site for ${selectedParty.party_name}` : 'Select a party first'}
                id="create-site-btn"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                <span>Create Site</span>
              </button>
            )}
          </div>

          {/* Search + Reset */}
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
                placeholder={selectedParty ? `Search Sites for ${selectedParty.party_name}...` : "Search Sites (Select a party first)..."}
                value={sitesSearch}
                onChange={(e) => setSitesSearch(e.target.value)}
                disabled={!selectedParty}
                aria-label="Search Sites"
                id="sites-search-input"
              />
              {sitesSearch && (
                <button
                  type="button"
                  className="um-search-clear-btn"
                  onClick={() => setSitesSearch('')}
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
              onClick={() => setSitesSearch('')}
              disabled={!sitesSearch}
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
          {!selectedParty ? (
            <div className="um-empty-state">
              <div className="um-empty-icon-wrap" style={{ background: 'var(--amber-50)', color: 'var(--amber-600)' }}>
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
              </div>
              <h3 className="um-empty-title">No Party Selected</h3>
              <p className="um-empty-desc">
                Please click on a row in the Parties table above to view and manage its associated sites.
              </p>
            </div>
          ) : sitesLoading ? (
            <div className="um-loading-state">
              <div className="spinner spinner-primary" style={{ width: 28, height: 28 }} />
              <span>Loading sites for {selectedParty.party_name}...</span>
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
                {sitesSearch ? 'No sites match your search' : `No sites found for ${selectedParty.party_name}`}
              </h3>
              <p className="um-empty-desc">
                {sitesSearch
                  ? `No site records matching "${sitesSearch}".`
                  : `Add the first site address or centering location for "${selectedParty.party_name}".`}
              </p>
              {!sitesSearch && canCreate && (
                <button type="button" className="btn-primary" onClick={handleOpenCreateSite}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                  <span>Create Site for {selectedParty.party_name}</span>
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="saas-desktop-table-wrap">
                <div className="ps-table-scroll-container">
                  <table className="um-table" id="sites-data-table">
                    <thead>
                      <tr>
                        <th style={{ minWidth: 180 }}>Site Address</th>
                        <th>Opening Balance</th>
                        <th>Tax Config</th>
                        <th style={{ textAlign: 'right', minWidth: 120 }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedSites.map((site) => (
                        <tr key={site.id} id={`site-row-${site.id}`}>
                          <td>
                            {(() => {
                              const formattedAddress = formatFullAddress(site);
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
                                onClick={() => handleOpenViewSite(site)}
                                id={`view-site-${site.id}`}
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
                                  onClick={() => handleOpenEditSite(site)}
                                  id={`edit-site-${site.id}`}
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
                                  onClick={() => handleOpenDeleteSite(site)}
                                  id={`delete-site-${site.id}`}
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

              {/* Mobile Card List for Sites */}
              <div className="saas-mobile-cards-list">
                {paginatedSites.map((site) => {
                  const formattedAddress = formatFullAddress(site);
                  return (
                    <div key={`mobile-site-${site.id}`} className="saas-mobile-card">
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
                            onClick={() => handleOpenViewSite(site)}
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
                              onClick={() => handleOpenEditSite(site)}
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
                              onClick={() => handleOpenDeleteSite(site)}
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
                        <div className="saas-mobile-card-line">
                          <svg className="saas-mobile-card-line-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                            <circle cx="12" cy="10" r="3" />
                          </svg>
                          <span style={{ fontWeight: 600, color: '#0f172a' }}>{formattedAddress || '—'}</span>
                        </div>

                        <div className="saas-mobile-card-footer">
                          <span style={{ fontSize: '0.76rem', color: '#64748b' }}>Opening Balance</span>
                          <span className="saas-mobile-amount">{formatCurrency(site.opening_balance)}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <TablePaginationBar
                totalItems={filteredSites.length}
                currentPage={safeSitesPage}
                pageSize={sitesPageSize}
                onPageChange={setSitesPage}
                onPageSizeChange={setSitesPageSize}
                itemLabel="sites"
              />
            </>
          )}
        </div>
      </section>

      {/* ========================================================================= */}
      {/* MODAL 1: CREATE PARTY                                                     */}
      {/* ========================================================================= */}
      {isCreatePartyOpen && (
        <div className="um-modal-backdrop" onClick={() => !partySubmitting && setIsCreatePartyOpen(false)}>
          <div
            className="um-modal-dialog modal-wide"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-party-title"
          >
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <line x1="19" y1="8" x2="19" y2="14" />
                    <line x1="22" y1="11" x2="16" y2="11" />
                  </svg>
                </div>
                <div>
                  <h3 id="create-party-title" className="um-modal-title">Create New Party</h3>
                  <p className="um-modal-subtitle">Add a new client or contractor party to your company</p>
                </div>
              </div>
              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => !partySubmitting && setIsCreatePartyOpen(false)}
                disabled={partySubmitting}
                aria-label="Close dialog"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleCreatePartySubmit}>
              <div className="um-modal-body">
                {partyFormErrors.general && (
                  <div className="um-form-alert error">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="8" x2="12" y2="12" />
                      <line x1="12" y1="16" x2="12.01" y2="16" />
                    </svg>
                    <span>{partyFormErrors.general}</span>
                  </div>
                )}

                {/* Party Name & Mobile */}
                <div className="um-form-grid-2">
                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="create-party-name">
                      Party Name <span className="um-required">*</span>
                    </label>
                    <input
                      id="create-party-name"
                      type="text"
                      className={`um-form-input no-icon ${partyFormErrors.party_name ? 'input-error' : ''}`}
                      placeholder="e.g., India Infra Developers"
                      value={partyForm.party_name}
                      onChange={(e) => setPartyForm({ ...partyForm, party_name: e.target.value })}
                      required
                    />
                    {partyFormErrors.party_name && (
                      <span className="um-input-error">{partyFormErrors.party_name}</span>
                    )}
                  </div>

                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="create-party-mobile">
                      Mobile Number
                    </label>
                    <input
                      id="create-party-mobile"
                      type="text"
                      maxLength={10}
                      className={`um-form-input no-icon ${partyFormErrors.mobile ? 'input-error' : ''}`}
                      placeholder="10-digit mobile number"
                      value={partyForm.mobile}
                      onChange={(e) => setPartyForm({ ...partyForm, mobile: e.target.value.replace(/\D/g, '') })}
                    />
                    {partyFormErrors.mobile && (
                      <span className="um-input-error">{partyFormErrors.mobile}</span>
                    )}
                  </div>
                </div>

                {/* Address Line 1 & 2 */}
                <div className="um-form-grid-2">
                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="create-party-addr1">
                      Address Line 1
                    </label>
                    <input
                      id="create-party-addr1"
                      type="text"
                      className="um-form-input no-icon"
                      placeholder="Building No, Street Name"
                      value={partyForm.address_line1}
                      onChange={(e) => setPartyForm({ ...partyForm, address_line1: e.target.value })}
                    />
                  </div>
                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="create-party-addr2">
                      Address Line 2
                    </label>
                    <input
                      id="create-party-addr2"
                      type="text"
                      className="um-form-input no-icon"
                      placeholder="Area or Landmark Name"
                      value={partyForm.address_line2}
                      onChange={(e) => setPartyForm({ ...partyForm, address_line2: e.target.value })}
                    />
                  </div>
                </div>

                {/* Place, State, Pincode */}
                <div className="um-form-grid-3">
                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="create-party-place">
                      Place / City
                    </label>
                    <input
                      id="create-party-place"
                      type="text"
                      className="um-form-input no-icon"
                      placeholder="City or town"
                      value={partyForm.place}
                      onChange={(e) => setPartyForm({ ...partyForm, place: e.target.value })}
                    />
                  </div>

                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="create-party-state">
                      State
                    </label>
                    <SearchableStateSelect
                      id="create-party-state"
                      name="state"
                      value={partyForm.state}
                      onChange={handlePartyStateChange}
                      error={Boolean(partyFormErrors.gst_number && !partyForm.state)}
                    />
                  </div>

                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="create-party-pincode">
                      Pincode
                    </label>
                    <input
                      id="create-party-pincode"
                      type="text"
                      maxLength={6}
                      className={`um-form-input no-icon ${partyFormErrors.pincode ? 'input-error' : ''}`}
                      placeholder="6 digits"
                      value={partyForm.pincode}
                      onChange={(e) => setPartyForm({ ...partyForm, pincode: e.target.value.replace(/\D/g, '') })}
                    />
                    {partyFormErrors.pincode && (
                      <span className="um-input-error">{partyFormErrors.pincode}</span>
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
                        name="gst_registration_type"
                        value="Unregistered"
                        checked={partyForm.gst_registration_type === 'Unregistered'}
                        onChange={(e) => setPartyForm({ ...partyForm, gst_registration_type: e.target.value })}
                      />
                      <span>Unregistered</span>
                    </label>
                    <label className="ps-radio-label">
                      <input
                        type="radio"
                        name="gst_registration_type"
                        value="Register"
                        checked={partyForm.gst_registration_type === 'Register'}
                        onChange={(e) => setPartyForm({ ...partyForm, gst_registration_type: e.target.value })}
                      />
                      <span>Registered</span>
                    </label>
                  </div>
                </div>

                {/* GST & PAN Numbers */}
                {partyForm.gst_registration_type === 'Register' && (
                  <div className="um-form-grid-2 ps-fade-in">
                    <div className="um-form-group">
                      <label className="um-form-label" htmlFor="create-party-gst">
                        GST Number <span className="um-required">*</span>
                      </label>
                      <input
                        id="create-party-gst"
                        type="text"
                        maxLength={15}
                        className={`um-form-input no-icon ${partyFormErrors.gst_number ? 'input-error' : ''}`}
                        placeholder={partyForm.gst_registration_type === 'Register' ? `e.g. ${getGstinCodeByState(partyForm.state) || ''}AAAAA0000A1Z5` : ''}
                        value={partyForm.gst_number}
                        onChange={(e) => handlePartyGstinChange(e.target.value)}
                      />
                      {partyFormErrors.gst_number && (
                        <span className="um-input-error">{partyFormErrors.gst_number}</span>
                      )}
                    </div>

                    <div className="um-form-group">
                      <label className="um-form-label" htmlFor="create-party-pan">
                        PAN Number <span className="um-required">*</span>
                      </label>
                      <input
                        id="create-party-pan"
                        type="text"
                        maxLength={10}
                        className={`um-form-input no-icon ${partyFormErrors.pan_number ? 'input-error' : ''}`}
                        placeholder="10-character PAN (e.g. ABCDE1234F)"
                        value={partyForm.pan_number}
                        onChange={(e) => setPartyForm({ ...partyForm, pan_number: e.target.value.toUpperCase() })}
                      />
                      {partyFormErrors.pan_number && (
                        <span className="um-input-error">{partyFormErrors.pan_number}</span>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="um-modal-footer">
                <button
                  type="button"
                  className="btn-modal-cancel"
                  onClick={() => setIsCreatePartyOpen(false)}
                  disabled={partySubmitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-modal-submit"
                  disabled={partySubmitting}
                  id="submit-create-party-btn"
                >
                  {partySubmitting ? (
                    <>
                      <div className="spinner spinner-white" style={{ width: 14, height: 14 }} />
                      <span>Creating Party...</span>
                    </>
                  ) : (
                    <span>Create Party</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: EDIT PARTY                                                       */}
      {/* ========================================================================= */}
      {isEditPartyOpen && activeParty && (
        <div className="um-modal-backdrop" onClick={() => !partySubmitting && setIsEditPartyOpen(false)}>
          <div
            className="um-modal-dialog modal-wide"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-party-title"
          >
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                  </svg>
                </div>
                <div>
                  <h3 id="edit-party-title" className="um-modal-title">Edit Party Details</h3>
                  <p className="um-modal-subtitle">Update information for {activeParty.party_name}</p>
                </div>
              </div>
              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => !partySubmitting && setIsEditPartyOpen(false)}
                disabled={partySubmitting}
                aria-label="Close dialog"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleEditPartySubmit}>
              <div className="um-modal-body">
                {partyFormErrors.general && (
                  <div className="um-form-alert error">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="8" x2="12" y2="12" />
                      <line x1="12" y1="16" x2="12.01" y2="16" />
                    </svg>
                    <span>{partyFormErrors.general}</span>
                  </div>
                )}

                {/* Party Name & Mobile */}
                <div className="um-form-grid-2">
                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="edit-party-name">
                      Party Name <span className="um-required">*</span>
                    </label>
                    <input
                      id="edit-party-name"
                      type="text"
                      className={`um-form-input no-icon ${partyFormErrors.party_name ? 'input-error' : ''}`}
                      value={partyForm.party_name}
                      onChange={(e) => setPartyForm({ ...partyForm, party_name: e.target.value })}
                      required
                    />
                    {partyFormErrors.party_name && (
                      <span className="um-input-error">{partyFormErrors.party_name}</span>
                    )}
                  </div>

                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="edit-party-mobile">
                      Mobile Number
                    </label>
                    <input
                      id="edit-party-mobile"
                      type="text"
                      maxLength={10}
                      className={`um-form-input no-icon ${partyFormErrors.mobile ? 'input-error' : ''}`}
                      value={partyForm.mobile}
                      onChange={(e) => setPartyForm({ ...partyForm, mobile: e.target.value.replace(/\D/g, '') })}
                    />
                    {partyFormErrors.mobile && (
                      <span className="um-input-error">{partyFormErrors.mobile}</span>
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
                        name="edit_gst_registration_type"
                        value="Unregistered"
                        checked={partyForm.gst_registration_type === 'Unregistered'}
                        onChange={(e) => setPartyForm({ ...partyForm, gst_registration_type: e.target.value })}
                      />
                      <span>Unregistered</span>
                    </label>
                    <label className="ps-radio-label">
                      <input
                        type="radio"
                        name="edit_gst_registration_type"
                        value="Register"
                        checked={partyForm.gst_registration_type === 'Register'}
                        onChange={(e) => setPartyForm({ ...partyForm, gst_registration_type: e.target.value })}
                      />
                      <span>Registered</span>
                    </label>
                  </div>
                </div>

                {/* GST & PAN Numbers */}
                {partyForm.gst_registration_type === 'Register' && (
                  <div className="um-form-grid-2 ps-fade-in">
                    <div className="um-form-group">
                      <label className="um-form-label" htmlFor="edit-party-gst">
                        GST Number <span className="um-required">*</span>
                      </label>
                      <input
                        id="edit-party-gst"
                        type="text"
                        maxLength={15}
                        className={`um-form-input no-icon ${partyFormErrors.gst_number ? 'input-error' : ''}`}
                        placeholder={partyForm.gst_registration_type === 'Register' ? `e.g. ${getGstinCodeByState(partyForm.state) || ''}AAAAA0000A1Z5` : ''}
                        value={partyForm.gst_number}
                        onChange={(e) => handlePartyGstinChange(e.target.value)}
                      />
                      {partyFormErrors.gst_number && (
                        <span className="um-input-error">{partyFormErrors.gst_number}</span>
                      )}
                    </div>

                    <div className="um-form-group">
                      <label className="um-form-label" htmlFor="edit-party-pan">
                        PAN Number <span className="um-required">*</span>
                      </label>
                      <input
                        id="edit-party-pan"
                        type="text"
                        maxLength={10}
                        className={`um-form-input no-icon ${partyFormErrors.pan_number ? 'input-error' : ''}`}
                        value={partyForm.pan_number}
                        onChange={(e) => setPartyForm({ ...partyForm, pan_number: e.target.value.toUpperCase() })}
                      />
                      {partyFormErrors.pan_number && (
                        <span className="um-input-error">{partyFormErrors.pan_number}</span>
                      )}
                    </div>
                  </div>
                )}

                {/* Address Line 1 & 2 */}
                <div className="um-form-grid-2">
                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="edit-party-addr1">
                      Address Line 1
                    </label>
                    <input
                      id="edit-party-addr1"
                      type="text"
                      className="um-form-input no-icon"
                      value={partyForm.address_line1}
                      onChange={(e) => setPartyForm({ ...partyForm, address_line1: e.target.value })}
                    />
                  </div>
                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="edit-party-addr2">
                      Address Line 2
                    </label>
                    <input
                      id="edit-party-addr2"
                      type="text"
                      className="um-form-input no-icon"
                      value={partyForm.address_line2}
                      onChange={(e) => setPartyForm({ ...partyForm, address_line2: e.target.value })}
                    />
                  </div>
                </div>

                {/* Place, State, Pincode */}
                <div className="um-form-grid-3">
                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="edit-party-place">
                      Place / City
                    </label>
                    <input
                      id="edit-party-place"
                      type="text"
                      className="um-form-input no-icon"
                      value={partyForm.place}
                      onChange={(e) => setPartyForm({ ...partyForm, place: e.target.value })}
                    />
                  </div>

                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="edit-party-state">
                      State
                    </label>
                    <SearchableStateSelect
                      id="edit-party-state"
                      name="state"
                      value={partyForm.state}
                      onChange={handlePartyStateChange}
                      error={Boolean(partyFormErrors.gst_number && !partyForm.state)}
                    />
                  </div>

                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="edit-party-pincode">
                      Pincode
                    </label>
                    <input
                      id="edit-party-pincode"
                      type="text"
                      maxLength={6}
                      className={`um-form-input no-icon ${partyFormErrors.pincode ? 'input-error' : ''}`}
                      value={partyForm.pincode}
                      onChange={(e) => setPartyForm({ ...partyForm, pincode: e.target.value.replace(/\D/g, '') })}
                    />
                    {partyFormErrors.pincode && (
                      <span className="um-input-error">{partyFormErrors.pincode}</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="um-modal-footer">
                <button
                  type="button"
                  className="btn-modal-cancel"
                  onClick={() => setIsEditPartyOpen(false)}
                  disabled={partySubmitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-modal-submit"
                  disabled={partySubmitting}
                  id="submit-edit-party-btn"
                >
                  {partySubmitting ? (
                    <>
                      <div className="spinner spinner-white" style={{ width: 14, height: 14 }} />
                      <span>Updating Party...</span>
                    </>
                  ) : (
                    <span>Update Party</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: DELETE PARTY CONFIRMATION                                        */}
      {/* ========================================================================= */}
      {isDeletePartyOpen && activeParty && (
        <div className="um-modal-backdrop" onClick={() => !partySubmitting && setIsDeletePartyOpen(false)}>
          <div
            className="um-modal-dialog modal-danger"
            onClick={(e) => e.stopPropagation()}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-party-title"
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
                  <h3 id="delete-party-title" className="um-modal-title">Delete Party?</h3>
                  <p className="um-modal-subtitle">Permanent action cannot be undone</p>
                </div>
              </div>
              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => !partySubmitting && setIsDeletePartyOpen(false)}
                disabled={partySubmitting}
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
                Are you sure you want to delete party{' '}
                <strong style={{ color: 'var(--slate-900)' }}>{activeParty.party_name}</strong>?
              </p>

              {activeParty.sites_count > 0 && (
                <div className="ps-warning-box">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.01" y2="16" />
                  </svg>
                  <span>
                    <strong>Warning:</strong> This party has{' '}
                    <strong>{activeParty.sites_count} associated site(s)</strong>. Deleting this party
                    will automatically delete all associated sites as well.
                  </span>
                </div>
              )}
            </div>

            <div className="um-modal-footer">
              <button
                type="button"
                className="btn-modal-cancel"
                onClick={() => setIsDeletePartyOpen(false)}
                disabled={partySubmitting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-modal-delete btn-modal-danger"
                onClick={handleDeletePartyConfirm}
                disabled={partySubmitting}
                id="confirm-delete-party-btn"
              >
                {partySubmitting ? (
                  <>
                    <div className="spinner spinner-white" style={{ width: 14, height: 14 }} />
                    <span>Deleting Party...</span>
                  </>
                ) : (
                  <span>Delete Party</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 4: VIEW PARTY DETAILS                                               */}
      {/* ========================================================================= */}
      {isViewPartyOpen && activeParty && (
        <div className="um-modal-backdrop" onClick={() => setIsViewPartyOpen(false)}>
          <div
            className="um-modal-dialog"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="view-party-title"
          >
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                  </svg>
                </div>
                <div>
                  <h3 id="view-party-title" className="um-modal-title">{activeParty.party_name}</h3>
                  <p className="um-modal-subtitle">Party Details &amp; Registration Information</p>
                </div>
              </div>
              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => setIsViewPartyOpen(false)}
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
                      className={`ps-tag ${activeParty.gst_registration_type === 'Register' ? 'tag-registered' : 'tag-unregistered'
                        }`}
                    >
                      {activeParty.gst_registration_type === 'Register' ? 'Registered' : 'Unregistered'}
                    </span>
                  </span>
                </div>

                <div className="ps-view-item">
                  <span className="ps-view-label">Mobile Number</span>
                  <span className="ps-view-val">{activeParty.mobile || '—'}</span>
                </div>

                <div className="ps-view-item">
                  <span className="ps-view-label">GST Number</span>
                  <span className="ps-view-val">{activeParty.gst_number || '—'}</span>
                </div>

                <div className="ps-view-item">
                  <span className="ps-view-label">PAN Number</span>
                  <span className="ps-view-val">{activeParty.pan_number || '—'}</span>
                </div>

                <div className="ps-view-item full-width">
                  <span className="ps-view-label">Full Address</span>
                  <span className="ps-view-val">
                    {[
                      activeParty.address_line1,
                      activeParty.address_line2,
                      activeParty.place,
                      activeParty.state,
                      activeParty.pincode,
                    ]
                      .filter(Boolean)
                      .join(', ') || 'No address provided'}
                  </span>
                </div>

                <div className="ps-view-item">
                  <span className="ps-view-label">Associated Sites</span>
                  <span className="ps-view-val">
                    <strong>{activeParty.sites_count || 0}</strong> site(s)
                  </span>
                </div>
              </div>
            </div>

            <div className="um-modal-footer">
              <button
                type="button"
                className="btn-modal-cancel"
                onClick={() => setIsViewPartyOpen(false)}
              >
                Close
              </button>
              <button
                type="button"
                className="btn-modal-submit"
                onClick={() => {
                  setSelectedParty(activeParty);
                  setIsViewPartyOpen(false);
                }}
              >
                Manage Sites for this Party
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 5: CREATE SITE                                                      */}
      {/* ========================================================================= */}
      {isCreateSiteOpen && selectedParty && (
        <div className="um-modal-backdrop" onClick={() => !siteSubmitting && setIsCreateSiteOpen(false)}>
          <div
            className="um-modal-dialog modal-wide"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-site-title"
          >
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon" style={{ background: 'var(--amber-50)', color: 'var(--amber-600)' }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                    <polyline points="9 22 9 12 15 12 15 22" />
                  </svg>
                </div>
                <div>
                  <h3 id="create-site-title" className="um-modal-title">Create New Site</h3>
                  <p className="um-modal-subtitle">
                    Adding site under party: <strong>{selectedParty.party_name}</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => !siteSubmitting && setIsCreateSiteOpen(false)}
                disabled={siteSubmitting}
                aria-label="Close dialog"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleCreateSiteSubmit}>
              <div className="um-modal-body">
                {siteFormErrors.general && (
                  <div className="um-form-alert error">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="8" x2="12" y2="12" />
                      <line x1="12" y1="16" x2="12.01" y2="16" />
                    </svg>
                    <span>{siteFormErrors.general}</span>
                  </div>
                )}

                {/* Party Association Notice */}
                <div className="ps-party-notice">
                  <span className="ps-notice-label">Associated Party:</span>
                  <span className="ps-notice-name">{selectedParty.party_name}</span>
                </div>

                {/* Site Address 1 & 2 */}
                <div className="um-form-grid-2">
                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="create-site-addr1">
                      Site Address Line 1 <span className="um-required">*</span>
                    </label>
                    <input
                      id="create-site-addr1"
                      type="text"
                      className={`um-form-input no-icon ${siteFormErrors.site_address1 ? 'input-error' : ''}`}
                      placeholder="Building No, Street Name"
                      value={siteForm.site_address1}
                      onChange={(e) => setSiteForm({ ...siteForm, site_address1: e.target.value })}
                      required
                    />
                    {siteFormErrors.site_address1 && (
                      <span className="um-input-error">{siteFormErrors.site_address1}</span>
                    )}
                  </div>

                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="create-site-addr2">
                      Site Address Line 2
                    </label>
                    <input
                      id="create-site-addr2"
                      type="text"
                      className="um-form-input no-icon"
                      placeholder="Area or Landmark Name"
                      value={siteForm.site_address_line2}
                      onChange={(e) => setSiteForm({ ...siteForm, site_address_line2: e.target.value })}
                    />
                  </div>
                </div>

                {/* Place, State, Pincode */}
                <div className="um-form-grid-3">
                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="create-site-place">
                      Place / City
                    </label>
                    <input
                      id="create-site-place"
                      type="text"
                      className="um-form-input no-icon"
                      placeholder="City or town"
                      value={siteForm.place}
                      onChange={(e) => setSiteForm({ ...siteForm, place: e.target.value })}
                    />
                  </div>

                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="create-site-state">
                      State
                    </label>
                    <SearchableStateSelect
                      id="create-site-state"
                      name="state"
                      value={siteForm.state}
                      onChange={handleSiteStateChange}
                      error={Boolean(siteFormErrors.state)}
                    />
                  </div>

                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="create-site-pincode">
                      Pincode
                    </label>
                    <input
                      id="create-site-pincode"
                      type="text"
                      maxLength={6}
                      className={`um-form-input no-icon ${siteFormErrors.pincode ? 'input-error' : ''}`}
                      placeholder="6 digits"
                      value={siteForm.pincode}
                      onChange={(e) => setSiteForm({ ...siteForm, pincode: e.target.value.replace(/\D/g, '') })}
                    />
                    {siteFormErrors.pincode && (
                      <span className="um-input-error">{siteFormErrors.pincode}</span>
                    )}
                  </div>
                </div>

                {/* Opening Balance */}
                <div className="um-form-group">
                  <label className="um-form-label" htmlFor="create-site-balance">
                    Opening Balance (₹)
                  </label>
                  <input
                    id="create-site-balance"
                    type="number"
                    step="0.01"
                    className={`um-form-input no-icon ${siteFormErrors.opening_balance ? 'input-error' : ''}`}
                    placeholder="0.00"
                    value={siteForm.opening_balance}
                    onChange={(e) => setSiteForm({ ...siteForm, opening_balance: e.target.value })}
                  />
                  {siteFormErrors.opening_balance && (
                    <span className="um-input-error">{siteFormErrors.opening_balance}</span>
                  )}
                </div>

                {/* Tax Configuration */}
                <div className="um-form-group">
                  <label className="um-form-label">Tax Configuration</label>
                  <div className="ps-radio-group">
                    <label className="ps-radio-label">
                      <input
                        type="radio"
                        name="create_site_tax_type"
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
                        name="create_site_tax_type"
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
                        name="create_site_tax_type"
                        value="igst"
                        checked={siteForm.tax_type === 'igst'}
                        disabled={isIntraState}
                        onChange={(e) => setSiteForm({ ...siteForm, tax_type: e.target.value })}
                      />
                      <span>IGST (Inter-state)</span>
                    </label>
                  </div>
                  {siteFormErrors.tax_type && (
                    <span className="um-input-error">{siteFormErrors.tax_type}</span>
                  )}
                  <span style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '4px', display: 'block' }}>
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

                    <div className="um-form-grid-2">
                      <div className="um-form-group">
                        <label className="um-form-label" htmlFor="create-site-gst-rate">
                          GST Rate (%)
                        </label>
                        <input
                          id="create-site-gst-rate"
                          type="number"
                          step="0.01"
                          min="0"
                          max="100"
                          className={`um-form-input no-icon ${siteFormErrors.gst_rate ? 'input-error' : ''}`}
                          placeholder="e.g. 18.00"
                          value={siteForm.gst_rate}
                          onChange={(e) => setSiteForm({ ...siteForm, gst_rate: e.target.value })}
                        />
                        {siteFormErrors.gst_rate && (
                          <span className="um-input-error">{siteFormErrors.gst_rate}</span>
                        )}
                      </div>

                      <div className="um-form-group">
                        <label className="um-form-label" htmlFor="create-site-ship-gstin">
                          Ship to GSTIN
                        </label>
                        <input
                          id="create-site-ship-gstin"
                          type="text"
                          maxLength={15}
                          className={`um-form-input no-icon ${siteFormErrors.ship_to_gstin ? 'input-error' : ''}`}
                          placeholder={`e.g. ${getGstinCodeByState(siteForm.state) || ''}AAAAA0000A1Z5`}
                          value={siteForm.ship_to_gstin}
                          onChange={(e) => handleSiteShipToGstinChange(e.target.value)}
                        />
                        {siteFormErrors.ship_to_gstin && (
                          <span className="um-input-error">{siteFormErrors.ship_to_gstin}</span>
                        )}
                      </div>

                      {/* sez (Only when tax_type === 'igst') */}
                      {siteForm.tax_type === 'igst' && (
                        <div className="um-form-group full-width">
                          <label className="ps-sez-checkbox-card" htmlFor="create-site-sez">
                            <input
                              id="create-site-sez"
                              type="checkbox"
                              checked={Boolean(siteForm.sez)}
                              onChange={(e) => setSiteForm({ ...siteForm, sez: e.target.checked })}
                            />
                            <div className="ps-sez-text-wrap">
                              <span className="ps-sez-title">Special Economic Zone (SEZ)</span>
                              <span className="ps-sez-desc">Check if supply destination is an SEZ Unit / Developer (Zero-rated under IGST)</span>
                            </div>
                          </label>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Notes (Optional) */}
                <div className="um-form-group full-width" style={{ marginTop: 14 }}>
                  <label className="um-form-label" htmlFor="create-site-notes">
                    Notes <span className="optional-badge">Optional</span>
                  </label>
                  <textarea
                    id="create-site-notes"
                    className="um-form-input no-icon"
                    style={{ height: 70, padding: '8px 12px', resize: 'vertical' }}
                    placeholder="Additional site instructions or remarks..."
                    value={siteForm.notes || ''}
                    onChange={(e) => setSiteForm({ ...siteForm, notes: e.target.value })}
                  />
                </div>
              </div>

              <div className="um-modal-footer">
                <button
                  type="button"
                  className="btn-modal-cancel"
                  onClick={() => setIsCreateSiteOpen(false)}
                  disabled={siteSubmitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-modal-submit"
                  disabled={siteSubmitting}
                  id="submit-create-site-btn"
                >
                  {siteSubmitting ? (
                    <>
                      <div className="spinner spinner-white" style={{ width: 14, height: 14 }} />
                      <span>Creating Site...</span>
                    </>
                  ) : (
                    <span>Create Site</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 6: EDIT SITE                                                        */}
      {/* ========================================================================= */}
      {isEditSiteOpen && activeSite && (
        <div className="um-modal-backdrop" onClick={() => !siteSubmitting && setIsEditSiteOpen(false)}>
          <div
            className="um-modal-dialog modal-wide"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-site-title"
          >
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon" style={{ background: 'var(--amber-50)', color: 'var(--amber-600)' }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                  </svg>
                </div>
                <div>
                  <h3 id="edit-site-title" className="um-modal-title">Edit Site Details</h3>
                  <p className="um-modal-subtitle">
                    Party: <strong>{activeSite.party_name || selectedParty?.party_name}</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => !siteSubmitting && setIsEditSiteOpen(false)}
                disabled={siteSubmitting}
                aria-label="Close dialog"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleEditSiteSubmit}>
              <div className="um-modal-body">
                {siteFormErrors.general && (
                  <div className="um-form-alert error">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="8" x2="12" y2="12" />
                      <line x1="12" y1="16" x2="12.01" y2="16" />
                    </svg>
                    <span>{siteFormErrors.general}</span>
                  </div>
                )}

                {/* Site Address 1 & 2 */}
                <div className="um-form-grid-2">
                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="edit-site-addr1">
                      Site Address Line 1 <span className="um-required">*</span>
                    </label>
                    <input
                      id="edit-site-addr1"
                      type="text"
                      className={`um-form-input no-icon ${siteFormErrors.site_address1 ? 'input-error' : ''}`}
                      value={siteForm.site_address1}
                      onChange={(e) => setSiteForm({ ...siteForm, site_address1: e.target.value })}
                      required
                    />
                    {siteFormErrors.site_address1 && (
                      <span className="um-input-error">{siteFormErrors.site_address1}</span>
                    )}
                  </div>

                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="edit-site-addr2">
                      Site Address Line 2
                    </label>
                    <input
                      id="edit-site-addr2"
                      type="text"
                      className="um-form-input no-icon"
                      value={siteForm.site_address_line2}
                      onChange={(e) => setSiteForm({ ...siteForm, site_address_line2: e.target.value })}
                    />
                  </div>
                </div>

                {/* Place, State, Pincode */}
                <div className="um-form-grid-3">
                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="edit-site-place">
                      Place / City
                    </label>
                    <input
                      id="edit-site-place"
                      type="text"
                      className="um-form-input no-icon"
                      value={siteForm.place}
                      onChange={(e) => setSiteForm({ ...siteForm, place: e.target.value })}
                    />
                  </div>

                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="edit-site-state">
                      State
                    </label>
                    <SearchableStateSelect
                      id="edit-site-state"
                      name="state"
                      value={siteForm.state}
                      onChange={handleSiteStateChange}
                      error={Boolean(siteFormErrors.state)}
                    />
                  </div>

                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="edit-site-pincode">
                      Pincode
                    </label>
                    <input
                      id="edit-site-pincode"
                      type="text"
                      maxLength={6}
                      className={`um-form-input no-icon ${siteFormErrors.pincode ? 'input-error' : ''}`}
                      value={siteForm.pincode}
                      onChange={(e) => setSiteForm({ ...siteForm, pincode: e.target.value.replace(/\D/g, '') })}
                    />
                    {siteFormErrors.pincode && (
                      <span className="um-input-error">{siteFormErrors.pincode}</span>
                    )}
                  </div>
                </div>

                {/* Opening Balance */}
                <div className="um-form-group">
                  <label className="um-form-label" htmlFor="edit-site-balance">
                    Opening Balance (₹)
                  </label>
                  <input
                    id="edit-site-balance"
                    type="number"
                    step="0.01"
                    className={`um-form-input no-icon ${siteFormErrors.opening_balance ? 'input-error' : ''}`}
                    value={siteForm.opening_balance}
                    onChange={(e) => setSiteForm({ ...siteForm, opening_balance: e.target.value })}
                  />
                  {siteFormErrors.opening_balance && (
                    <span className="um-input-error">{siteFormErrors.opening_balance}</span>
                  )}
                </div>

                {/* Tax Configuration */}
                <div className="um-form-group">
                  <label className="um-form-label">Tax Configuration</label>
                  <div className="ps-radio-group">
                    <label className="ps-radio-label">
                      <input
                        type="radio"
                        name="edit_site_tax_type"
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
                        name="edit_site_tax_type"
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
                        name="edit_site_tax_type"
                        value="igst"
                        checked={siteForm.tax_type === 'igst'}
                        disabled={isIntraState}
                        onChange={(e) => setSiteForm({ ...siteForm, tax_type: e.target.value })}
                      />
                      <span>IGST (Inter-state)</span>
                    </label>
                  </div>
                  {siteFormErrors.tax_type && (
                    <span className="um-input-error">{siteFormErrors.tax_type}</span>
                  )}
                  <span style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '4px', display: 'block' }}>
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

                    <div className="um-form-grid-2">
                      <div className="um-form-group">
                        <label className="um-form-label" htmlFor="edit-site-gst-rate">
                          GST Rate (%)
                        </label>
                        <input
                          id="edit-site-gst-rate"
                          type="number"
                          step="0.01"
                          min="0"
                          max="100"
                          className={`um-form-input no-icon ${siteFormErrors.gst_rate ? 'input-error' : ''}`}
                          placeholder="e.g. 18.00"
                          value={siteForm.gst_rate}
                          onChange={(e) => setSiteForm({ ...siteForm, gst_rate: e.target.value })}
                        />
                        {siteFormErrors.gst_rate && (
                          <span className="um-input-error">{siteFormErrors.gst_rate}</span>
                        )}
                      </div>

                      <div className="um-form-group">
                        <label className="um-form-label" htmlFor="edit-site-ship-gstin">
                          Ship to GSTIN
                        </label>
                        <input
                          id="edit-site-ship-gstin"
                          type="text"
                          maxLength={15}
                          className={`um-form-input no-icon ${siteFormErrors.ship_to_gstin ? 'input-error' : ''}`}
                          placeholder={`e.g. ${getGstinCodeByState(siteForm.state) || ''}AAAAA0000A1Z5`}
                          value={siteForm.ship_to_gstin}
                          onChange={(e) => handleSiteShipToGstinChange(e.target.value)}
                        />
                        {siteFormErrors.ship_to_gstin && (
                          <span className="um-input-error">{siteFormErrors.ship_to_gstin}</span>
                        )}
                      </div>

                      {/* sez (Only when tax_type === 'igst') */}
                      {siteForm.tax_type === 'igst' && (
                        <div className="um-form-group full-width">
                          <label className="ps-sez-checkbox-card" htmlFor="edit-site-sez">
                            <input
                              id="edit-site-sez"
                              type="checkbox"
                              checked={Boolean(siteForm.sez)}
                              onChange={(e) => setSiteForm({ ...siteForm, sez: e.target.checked })}
                            />
                            <div className="ps-sez-text-wrap">
                              <span className="ps-sez-title">Special Economic Zone (SEZ)</span>
                              <span className="ps-sez-desc">Check if supply destination is an SEZ Unit / Developer (Zero-rated under IGST)</span>
                            </div>
                          </label>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Notes (Optional) */}
                <div className="um-form-group full-width" style={{ marginTop: 14 }}>
                  <label className="um-form-label" htmlFor="edit-site-notes">
                    Notes <span className="optional-badge">Optional</span>
                  </label>
                  <textarea
                    id="edit-site-notes"
                    className="um-form-input no-icon"
                    style={{ height: 70, padding: '8px 12px', resize: 'vertical' }}
                    placeholder="Additional site instructions or remarks..."
                    value={siteForm.notes || ''}
                    onChange={(e) => setSiteForm({ ...siteForm, notes: e.target.value })}
                  />
                </div>
              </div>

              <div className="um-modal-footer">
                <button
                  type="button"
                  className="btn-modal-cancel"
                  onClick={() => setIsEditSiteOpen(false)}
                  disabled={siteSubmitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-modal-submit"
                  disabled={siteSubmitting}
                  id="submit-edit-site-btn"
                >
                  {siteSubmitting ? (
                    <>
                      <div className="spinner spinner-white" style={{ width: 14, height: 14 }} />
                      <span>Updating Site...</span>
                    </>
                  ) : (
                    <span>Update Site</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 7: DELETE SITE CONFIRMATION                                         */}
      {/* ========================================================================= */}
      {isDeleteSiteOpen && activeSite && (
        <div className="um-modal-backdrop" onClick={() => !siteSubmitting && setIsDeleteSiteOpen(false)}>
          <div
            className="um-modal-dialog modal-danger"
            onClick={(e) => e.stopPropagation()}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-site-title"
          >
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon icon-danger">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                    <line x1="12" y1="9" x2="12" y2="13" />
                    <line x1="12" y1="16" x2="12.01" y2="16" />
                  </svg>
                </div>
                <div>
                  <h3 id="delete-site-title" className="um-modal-title">Delete Site?</h3>
                  <p className="um-modal-subtitle">Permanent action cannot be undone</p>
                </div>
              </div>
              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => !siteSubmitting && setIsDeleteSiteOpen(false)}
                disabled={siteSubmitting}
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
                Are you sure you want to delete site{' '}
                <strong style={{ color: 'var(--slate-900)' }}>{activeSite.site_address1}</strong>?
              </p>
              <p style={{ color: 'var(--slate-500)', fontSize: '0.84rem' }}>
                Associated Party: <strong>{activeSite.party_name || selectedParty?.party_name}</strong>
              </p>
            </div>

            <div className="um-modal-footer">
              <button
                type="button"
                className="btn-modal-cancel"
                onClick={() => setIsDeleteSiteOpen(false)}
                disabled={siteSubmitting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-modal-delete btn-modal-danger"
                onClick={handleDeleteSiteConfirm}
                disabled={siteSubmitting}
                id="confirm-delete-site-btn"
              >
                {siteSubmitting ? (
                  <>
                    <div className="spinner spinner-white" style={{ width: 14, height: 14 }} />
                    <span>Deleting Site...</span>
                  </>
                ) : (
                  <span>Delete Site</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 8: VIEW SITE DETAILS                                                */}
      {/* ========================================================================= */}
      {isViewSiteOpen && activeSite && (
        <div className="um-modal-backdrop" onClick={() => setIsViewSiteOpen(false)}>
          <div
            className="um-modal-dialog"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="view-site-title"
          >
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon" style={{ background: 'var(--amber-50)', color: 'var(--amber-600)' }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                    <polyline points="9 22 9 12 15 12 15 22" />
                  </svg>
                </div>
                <div>
                  <h3 id="view-site-title" className="um-modal-title">{activeSite.site_address1}</h3>
                  <p className="um-modal-subtitle">
                    Party: <strong>{activeSite.party_name || selectedParty?.party_name}</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => setIsViewSiteOpen(false)}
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
                  <span className="ps-view-label">Associated Party</span>
                  <span className="ps-view-val">
                    <strong>{activeSite.party_name || selectedParty?.party_name}</strong>
                  </span>
                </div>

                <div className="ps-view-item">
                  <span className="ps-view-label">Opening Balance</span>
                  <span className="ps-view-val" style={{ fontWeight: 700, color: 'var(--slate-900)' }}>
                    {formatCurrency(activeSite.opening_balance)}
                  </span>
                </div>

                <div className="ps-view-item">
                  <span className="ps-view-label">Tax Option</span>
                  <span className="ps-view-val">
                    {activeSite.SGST_CGST ? (
                      <span className="ps-tax-pill pill-sgst">SGST + CGST (Intra-state)</span>
                    ) : activeSite.IGST ? (
                      <span className="ps-tax-pill pill-igst">IGST (Inter-state)</span>
                    ) : (
                      <span className="ps-tax-pill pill-exempt">None / Tax Exempt</span>
                    )}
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

                <div className="ps-view-item full-width">
                  <span className="ps-view-label">Site Full Address</span>
                  <span className="ps-view-val">
                    {[
                      activeSite.site_address1,
                      activeSite.site_address_line2,
                      activeSite.place,
                      activeSite.state,
                      activeSite.pincode,
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </span>
                </div>
              </div>
            </div>

            <div className="um-modal-footer">
              <button
                type="button"
                className="btn-modal-cancel"
                onClick={() => setIsViewSiteOpen(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
