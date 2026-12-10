'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import TableMaterialCombobox from './TableMaterialCombobox';
import ToastNotification from '@/components/ToastNotification';
import {
  formatDisplayDateTime,
  getCurrentLocalDateTime,
  toDateTimeLocalValue,
  toMySqlDateTime,
} from '@/lib/dateTime';
import { calculateTaxableAmount } from '@/lib/quotations';
import { formatFullAddress } from '@/lib/address';
import { usePermissions } from '@/components/PermissionContext';
import TablePaginationBar from '@/components/TablePaginationBar';

// Sanitizes input to allow valid decimal numbers (digits 0-9 and at most one decimal point, max 2 decimal places)
const sanitizeDecimal = (val) => {
  if (val === undefined || val === null) return '';
  let str = String(val).replace(/[^0-9.]/g, '');
  const parts = str.split('.');
  if (parts.length > 2) {
    str = parts[0] + '.' + parts.slice(1).join('');
  }
  const [intPart, decPart] = str.split('.');
  if (decPart !== undefined) {
    return `${intPart}.${decPart.slice(0, 2)}`;
  }
  return str;
};

export default function QuotationPageView() {
  const { canCreate, canEdit, canDelete } = usePermissions();
  // ==========================================
  // STATE: QUOTATIONS LIST
  // ==========================================
  const [quotations, setQuotations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // ==========================================
  // STATE: MATERIALS (FOR DROPDOWN)
  // ==========================================
  const [materials, setMaterials] = useState([]);
  const [materialsLoading, setMaterialsLoading] = useState(false);

  // ==========================================
  // STATE: PARTIES (FOR CUSTOMER NAME COMBOBOX)
  // ==========================================
  const [partyNames, setPartyNames] = useState([]);
  const [partyOptions, setPartyOptions] = useState([]);
  const [partiesMap, setPartiesMap] = useState({});
  const [partiesLoading, setPartiesLoading] = useState(false);
  const [comboboxOpen, setComboboxOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const comboboxRef = useRef(null);
  const selectedPartyIdRef = useRef(null);
  const customerNameValRef = useRef('');

  // ==========================================
  // STATE: SITES (FOR SITE ADDRESS COMBOBOX)
  // ==========================================
  const [sitesList, setSitesList] = useState([]);
  const [sitesLoading, setSitesLoading] = useState(false);
  const [siteComboboxOpen, setSiteComboboxOpen] = useState(false);
  const [siteHighlightedIndex, setSiteHighlightedIndex] = useState(-1);
  const siteComboboxRef = useRef(null);

  // ==========================================
  // STATE: TOAST NOTIFICATIONS
  // ==========================================
  const [notification, setNotification] = useState(null); // { type: 'success' | 'error', message: string }

  const showToast = (message, type = 'success') => {
    setNotification({ type, message });
    setTimeout(() => {
      setNotification((curr) => (curr?.message === message ? null : curr));
    }, 4500);
  };

  // ==========================================
  // STATE: MODALS
  // ==========================================
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isViewOpen, setIsViewOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [activeQuotation, setActiveQuotation] = useState(null);
  const [viewLoading, setViewLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [downloadingId, setDownloadingId] = useState(null);

  // Form State
  const initialQuotationForm = {
    id: '',
    date: '',
    customer_name: '',
    party_id: null,
    customer_address: '',
    project_name: '',
    site_address: '',
    site_id: null,
    loading_or_unloading_charge_at_godown: '',
    transport_taken_or_return: '',
    total_deposit_amount: '',
    notes: '',
  };

  const createEmptyItem = () => ({
    id: Date.now() + Math.random(),
    db_id: null,
    material_id: '',
    material_name: '',
    qty: '1',
    rate: '',
    days: '30',
    amount: '0.00',
    remarks: '',
  });

  const [form, setForm] = useState(initialQuotationForm);
  const [formErrors, setFormErrors] = useState({});
  const [items, setItems] = useState([createEmptyItem()]);

  // Always guarantee that items has at least one item row whenever create or edit modal is active
  useEffect(() => {
    if (isCreateOpen || isEditOpen) {
      setItems((prev) => (Array.isArray(prev) && prev.length > 0 ? prev : [createEmptyItem()]));
    }
  }, [isCreateOpen, isEditOpen]);

  // Currency Formatter
  const formatCurrency = (val) => {
    const num = parseFloat(val);
    if (isNaN(num)) return '₹0.00';
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(num);
  };

  // Format Date & Time for Table display without timezone conversion
  const formatDateTime = formatDisplayDateTime;

  // ==========================================
  // DATA FETCHING: QUOTATIONS
  // ==========================================
  const fetchQuotations = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/quotations');
      const data = await res.json();
      if (data.success && Array.isArray(data.quotations)) {
        setQuotations(data.quotations);
      } else {
        showToast(data.message || 'Failed to load quotations.', 'error');
      }
    } catch (err) {
      console.error('Failed to fetch quotations:', err);
      showToast('Network error while loading quotations.', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  // ==========================================
  // DATA FETCHING: MATERIALS
  // ==========================================
  const fetchMaterials = useCallback(async () => {
    try {
      setMaterialsLoading(true);
      const res = await fetch('/api/materials?sort=name_asc');
      const data = await res.json();
      if (data.success && Array.isArray(data.materials)) {
        const sorted = [...data.materials].sort((a, b) =>
          (a.material_name || '').localeCompare(b.material_name || '', undefined, { sensitivity: 'base' })
        );
        setMaterials(sorted);
      }
    } catch (err) {
      console.error('Failed to fetch materials:', err);
    } finally {
      setMaterialsLoading(false);
    }
  }, []);

  // Sorted materials in ascending alphabetical order (A to Z)
  const sortedMaterials = useMemo(() => {
    return [...materials].sort((a, b) =>
      (a.material_name || '').localeCompare(b.material_name || '', undefined, { sensitivity: 'base' })
    );
  }, [materials]);

  // ==========================================
  // FORMAT CUSTOMER ADDRESS FROM PARTY DETAILS
  // Formats address_line1, address_line2, place, state, pincode, mobile
  // Handles empty/null fields gracefully without stray commas or blank lines
  // ==========================================
  const formatCustomerAddress = (party) => {
    if (!party) return '';

    const clean = (val) => (val ? String(val).trim().replace(/,+$/, '').trim() : '');

    const line1 = clean(party.address_line1);
    const line2 = clean(party.address_line2);
    const place = clean(party.place);
    const state = clean(party.state);
    const pincode = clean(party.pincode);
    const mobile = clean(party.mobile);

    // 1. Street line: address_line1,address_line2
    const streetParts = [];
    if (line1) streetParts.push(line1);
    if (line2) streetParts.push(line2);
    const streetLine = streetParts.join(',');

    // 2. City, State, Pincode line: place, state - pincode
    let statePin = '';
    if (state && pincode) {
      statePin = `${state} - ${pincode}`;
    } else if (state) {
      statePin = state;
    } else if (pincode) {
      statePin = pincode;
    }

    let cityStateLine = '';
    if (place && statePin) {
      cityStateLine = `${place}, ${statePin}`;
    } else if (place) {
      cityStateLine = place;
    } else if (statePin) {
      cityStateLine = statePin;
    }

    // 3. Mobile line: Mobile : {mobile}
    const mobileLine = mobile ? `Mobile : ${mobile}` : '';

    const lines = [];
    if (streetLine) lines.push(streetLine);
    if (cityStateLine) lines.push(cityStateLine);
    if (mobileLine) lines.push(mobileLine);

    if (lines.length === 0) return '';

    // Append comma to each line except the last line
    return lines
      .map((l, idx) => (idx < lines.length - 1 ? (l.endsWith(',') ? l : `${l},`) : (l.endsWith(',') ? l.slice(0, -1) : l)))
      .join('\n');
  };

  // ==========================================
  // FORMATTING HELPER: SITE ADDRESS
  // Merges: site_address1, site_address_line2, place, state - pincode
  // ==========================================
  const formatSiteAddress = (site) => {
    if (!site) return '';
    const addr1 = (site.site_address1 || '').trim();
    const addr2 = (site.site_address_line2 || '').trim();
    const place = (site.place || '').trim();
    const state = (site.state || '').trim();
    const pin = (site.pincode || '').trim();

    let statePin = '';
    if (state && pin) {
      statePin = `${state} - ${pin}`;
    } else if (state) {
      statePin = state;
    } else if (pin) {
      statePin = pin;
    }

    const parts = [];
    if (addr1) parts.push(addr1);
    if (addr2) parts.push(addr2);
    if (place) parts.push(place);
    if (statePin) parts.push(statePin);

    return parts.join(', ');
  };

  // ==========================================
  // DATA FETCHING: SITES FOR SELECTED PARTY
  // Uses party_id to call Site API (/api/sites?party_id={party_id})
  // ==========================================
  const fetchSitesForParty = useCallback(async (partyId) => {
    if (!partyId) {
      setSitesList([]);
      return;
    }
    try {
      setSitesLoading(true);
      const res = await fetch(`/api/sites?party_id=${encodeURIComponent(partyId)}`);
      const data = await res.json();
      if (data.success && Array.isArray(data.sites)) {
        const mapped = data.sites.map((s) => ({
          id: s.id,
          formattedAddress: formatSiteAddress(s),
          raw: s,
        }));
        setSitesList(mapped);
      } else {
        setSitesList([]);
      }
    } catch (err) {
      console.error('Error fetching sites for party:', err);
      setSitesList([]);
    } finally {
      setSitesLoading(false);
    }
  }, []);

  // ==========================================
  // DATA FETCHING: PARTIES (CUSTOMER NAMES & DETAILS)
  // Fetches parties from Parties API to populate combobox & address details
  // ==========================================
  const fetchPartyNames = useCallback(async () => {
    try {
      setPartiesLoading(true);
      const res = await fetch('/api/parties');
      const data = await res.json();
      if (data.success && Array.isArray(data.parties)) {
        const options = [];
        const map = {};

        data.parties.forEach((p) => {
          if (p && p.party_name && p.party_name.trim()) {
            const cleanName = p.party_name.trim();
            const partyObj = {
              id: p.id,
              party_id: p.id,
              party_name: cleanName,
              address_line1: p.address_line1 || '',
              address_line2: p.address_line2 || '',
              place: p.place || '',
              state: p.state || '',
              pincode: p.pincode || '',
              mobile: p.mobile || '',
            };
            options.push(partyObj);
            map[String(p.id)] = partyObj;
            if (!map[cleanName.toLowerCase()]) {
              map[cleanName.toLowerCase()] = partyObj;
            }
          }
        });

        const sortedOptions = options.sort((a, b) => {
          const cmp = a.party_name.localeCompare(b.party_name, undefined, { sensitivity: 'base' });
          return cmp !== 0 ? cmp : (Number(a.id) || 0) - (Number(b.id) || 0);
        });
        setPartyOptions(sortedOptions);
        setPartyNames(sortedOptions.map((p) => p.party_name));
        setPartiesMap(map);
      } else {
        console.error('Failed to load party names:', data.message);
      }
    } catch (err) {
      console.error('Error fetching party names for combobox:', err);
    } finally {
      setPartiesLoading(false);
    }
  }, []);

  // Initial load: Quotations, Materials, Party Names
  useEffect(() => {
    fetchQuotations();
    fetchMaterials();
    fetchPartyNames();
  }, [fetchQuotations, fetchMaterials, fetchPartyNames]);

  // Close comboboxes when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (comboboxRef.current && !comboboxRef.current.contains(event.target)) {
        setComboboxOpen(false);
      }
      if (siteComboboxRef.current && !siteComboboxRef.current.contains(event.target)) {
        setSiteComboboxOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // Filtered party options for combobox search (retains all entries including duplicate names)
  const filteredPartyOptions = useMemo(() => {
    if (!form.customer_name?.trim()) {
      return partyOptions;
    }
    const q = form.customer_name.trim().toLowerCase();
    return partyOptions.filter((p) => p.party_name.toLowerCase().includes(q));
  }, [partyOptions, form.customer_name]);

  const duplicatePartyNames = useMemo(() => {
    const counts = new Map();
    partyOptions.forEach((p) => {
      const k = (p.party_name || '').trim().toLowerCase();
      counts.set(k, (counts.get(k) || 0) + 1);
    });
    const dups = new Set();
    counts.forEach((cnt, key) => {
      if (cnt > 1) dups.add(key);
    });
    return dups;
  }, [partyOptions]);

  useEffect(() => {
    selectedPartyIdRef.current = form.party_id || null;
    customerNameValRef.current = form.customer_name || '';
  }, [form.party_id, form.customer_name]);

  // Combobox: user selects a party from dropdown
  // Automatically fetches and populates customer details & fetches customer sites
  const handleSelectParty = async (partyOrName) => {
    const isObj = partyOrName && typeof partyOrName === 'object';
    const selectedPartyName = isObj ? partyOrName.party_name : String(partyOrName || '');
    let partyDetails = isObj
      ? partyOrName
      : partiesMap[selectedPartyName.toLowerCase()];

    // Only fetch from API by name if no specific party object/id was supplied
    if (!partyDetails || !partyDetails.id) {
      try {
        const res = await fetch(`/api/parties?name=${encodeURIComponent(selectedPartyName)}`);
        const data = await res.json();
        if (data.success && data.party) {
          partyDetails = {
            id: data.party.id,
            party_id: data.party.id,
            party_name: data.party.party_name || selectedPartyName,
            address_line1: data.party.address_line1 || '',
            address_line2: data.party.address_line2 || '',
            place: data.party.place || '',
            state: data.party.state || '',
            pincode: data.party.pincode || '',
            mobile: data.party.mobile || '',
          };
          setPartiesMap((prev) => ({
            ...prev,
            [selectedPartyName.toLowerCase()]: partyDetails,
            [String(data.party.id)]: partyDetails,
          }));
        }
      } catch (err) {
        console.error('Error fetching party details:', err);
      }
    }

    const partyId = partyDetails?.id || partyDetails?.party_id || null;
    const autoAddress = formatCustomerAddress(partyDetails);

    selectedPartyIdRef.current = partyId;
    customerNameValRef.current = selectedPartyName;

    setForm((prev) => ({
      ...prev,
      customer_name: selectedPartyName,
      party_id: partyId,
      customer_address: autoAddress,
      // Whenever Customer Name changes, reset site address and site_id
      site_address: '',
      site_id: null,
    }));
    setFormErrors((prev) => ({ ...prev, customer_name: null }));
    setComboboxOpen(false);
    setHighlightedIndex(-1);
    setSitesList([]);

    // Fetch site addresses using the newly selected party_id
    if (partyId) {
      fetchSitesForParty(partyId);
    }
  };

  // Combobox: user types into input to filter
  const handleCustomerNameChange = (e) => {
    const value = e.target.value;
    customerNameValRef.current = value;
    selectedPartyIdRef.current = null;
    if (!value || !value.trim()) {
      setForm((prev) => ({
        ...prev,
        customer_name: value,
        party_id: null,
        customer_address: '',
        site_address: '',
        site_id: null,
      }));
      setSitesList([]);
    } else {
      setForm((prev) => ({ ...prev, customer_name: value, party_id: null }));
    }
    setComboboxOpen(true);
    setHighlightedIndex(0);
    if (formErrors.customer_name) {
      setFormErrors((prev) => ({ ...prev, customer_name: null }));
    }
  };

  // Combobox: enforce no custom customer names on blur
  const handleCustomerNameBlur = () => {
    setTimeout(() => {
      setComboboxOpen(false);
      const val = (customerNameValRef.current || '').trim();
      const currentPartyId = selectedPartyIdRef.current;

      if (!val) {
        selectedPartyIdRef.current = null;
        customerNameValRef.current = '';
        setForm((prev) => ({
          ...prev,
          customer_name: '',
          party_id: null,
          customer_address: '',
          site_address: '',
          site_id: null,
        }));
        setSitesList([]);
        return;
      }

      const existingMatched = currentPartyId
        ? partyOptions.find(
          (p) => String(p.id) === String(currentPartyId) && p.party_name.toLowerCase() === val.toLowerCase()
        )
        : null;
      const matched =
        existingMatched ||
        partyOptions.find((p) => p.party_name.toLowerCase() === val.toLowerCase());

      if (matched) {
        if (!existingMatched) {
          handleSelectParty(matched);
        }
      } else {
        selectedPartyIdRef.current = null;
        customerNameValRef.current = '';
        // Disallow custom manual entries not present in API response
        setForm((prev) => ({
          ...prev,
          customer_name: '',
          party_id: null,
          customer_address: '',
          site_address: '',
          site_id: null,
        }));
        setSitesList([]);
        setFormErrors((prev) => ({
          ...prev,
          customer_name: 'Custom customer names are not allowed. Please select an existing party from the dropdown list.',
        }));
        showToast('Custom customer name is not permitted. Please select a party from the dropdown list.', 'error');
      }
    }, 180);
  };

  // Combobox: keyboard arrow navigation & enter selection
  const handleCustomerNameKeyDown = (e) => {
    if (!comboboxOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setComboboxOpen(true);
        setHighlightedIndex(0);
        return;
      }
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        prev < filteredPartyOptions.length - 1 ? prev + 1 : 0
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        prev > 0 ? prev - 1 : filteredPartyOptions.length - 1
      );
    } else if (e.key === 'Enter') {
      if (comboboxOpen && highlightedIndex >= 0 && highlightedIndex < filteredPartyOptions.length) {
        e.preventDefault();
        handleSelectParty(filteredPartyOptions[highlightedIndex]);
      }
    } else if (e.key === 'Escape') {
      setComboboxOpen(false);
    }
  };

  // ==========================================
  // SITE ADDRESS COMBOBOX LOGIC
  // ==========================================
  // Filtered site addresses for combobox search
  const filteredSiteAddresses = useMemo(() => {
    if (!form.site_address?.trim()) {
      return sitesList;
    }
    const q = form.site_address.trim().toLowerCase();
    return sitesList.filter((item) =>
      item.formattedAddress.toLowerCase().includes(q)
    );
  }, [sitesList, form.site_address]);

  // Combobox: user selects a site address from dropdown
  const handleSelectSiteAddress = (siteItem) => {
    setForm((prev) => ({
      ...prev,
      site_address: siteItem.formattedAddress,
      site_id: siteItem.id,
    }));
    setSiteComboboxOpen(false);
    setSiteHighlightedIndex(-1);
    if (formErrors.site_address) {
      setFormErrors((prev) => ({ ...prev, site_address: null }));
    }
  };

  // Combobox: user types into site address input to filter
  const handleSiteAddressChange = (e) => {
    const value = e.target.value;
    const matched = sitesList.find(
      (s) => s.formattedAddress.toLowerCase() === value.trim().toLowerCase()
    );
    setForm((prev) => ({
      ...prev,
      site_address: value,
      site_id: matched ? matched.id : null,
    }));
    setSiteComboboxOpen(true);
    setSiteHighlightedIndex(0);
    if (formErrors.site_address) {
      setFormErrors((prev) => ({ ...prev, site_address: null }));
    }
  };

  // Combobox: close site dropdown on blur
  const handleSiteAddressBlur = () => {
    setTimeout(() => {
      setSiteComboboxOpen(false);
      const val = form.site_address?.trim() || '';
      if (!val) {
        setForm((prev) => ({ ...prev, site_id: null }));
        return;
      }
      const matched = sitesList.find(
        (s) => s.formattedAddress.toLowerCase() === val.toLowerCase()
      );
      if (matched) {
        setForm((prev) => ({
          ...prev,
          site_address: matched.formattedAddress,
          site_id: matched.id,
        }));
      }
    }, 180);
  };

  // Combobox: keyboard arrow navigation & enter selection for site address
  const handleSiteAddressKeyDown = (e) => {
    if (!siteComboboxOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setSiteComboboxOpen(true);
        setSiteHighlightedIndex(0);
        return;
      }
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSiteHighlightedIndex((prev) =>
        prev < filteredSiteAddresses.length - 1 ? prev + 1 : 0
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSiteHighlightedIndex((prev) =>
        prev > 0 ? prev - 1 : filteredSiteAddresses.length - 1
      );
    } else if (e.key === 'Enter') {
      if (siteComboboxOpen && siteHighlightedIndex >= 0 && siteHighlightedIndex < filteredSiteAddresses.length) {
        e.preventDefault();
        handleSelectSiteAddress(filteredSiteAddresses[siteHighlightedIndex]);
      }
    } else if (e.key === 'Escape') {
      setSiteComboboxOpen(false);
    }
  };

  // ==========================================
  // FILTERED QUOTATIONS
  // ==========================================
  const filteredQuotations = useMemo(() => {
    if (!search.trim()) return quotations;
    const q = search.toLowerCase().trim();
    return quotations.filter((item) => {
      const qNum = String(item.id || '').toLowerCase();
      const cName = (item.customer_name || '').toLowerCase();
      const pName = (item.project_name || '').toLowerCase();
      const sAddr = (item.site_address || '').toLowerCase();
      return (
        qNum.includes(q) ||
        cName.includes(q) ||
        pName.includes(q) ||
        sAddr.includes(q)
      );
    });
  }, [quotations, search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredQuotations.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedQuotations = useMemo(() => {
    const start = (safeCurrentPage - 1) * pageSize;
    return filteredQuotations.slice(start, start + pageSize);
  }, [filteredQuotations, safeCurrentPage, pageSize]);

  // ==========================================
  // ITEM AMOUNTS & TOTALS CALCULATION
  // ==========================================
  // Item Total = Quantity × Rate × Days
  const calculateItemAmount = (qty, rate, days) => {
    const q = parseInt(qty, 10) || 0;
    const r = parseFloat(rate) || 0;
    const d = parseInt(days, 10) || 0;
    return (q * r * d).toFixed(2);
  };

  // Material Items Total = First Item Total + Second Item Total
  const firstItemTotal = useMemo(() => {
    if (!Array.isArray(items) || items.length === 0) return 0;
    const q = parseInt(items[0]?.qty, 10) || 0;
    const r = parseFloat(items[0]?.rate) || 0;
    const d = parseInt(items[0]?.days, 10) || 0;
    return q * r * d;
  }, [items]);

  const secondItemTotal = useMemo(() => {
    if (!Array.isArray(items) || items.length < 2) return 0;
    const q = parseInt(items[1]?.qty, 10) || 0;
    const r = parseFloat(items[1]?.rate) || 0;
    const d = parseInt(items[1]?.days, 10) || 0;
    return q * r * d;
  }, [items]);

  const materialItemsTotal = useMemo(() => {
    return firstItemTotal + secondItemTotal;
  }, [firstItemTotal, secondItemTotal]);

  // Loading & Unloading Checkbox States
  const [isLoadingSelected, setIsLoadingSelected] = useState(false);
  const [isUnloadingSelected, setIsUnloadingSelected] = useState(false);

  // Automatic Loading / Unloading Charge Calculation
  // Scenario 1: Only Loading is selected -> First Item Total + Second Item Total
  // Scenario 2: Only Unloading is selected -> First Item Total + Second Item Total
  // Scenario 3: Both Loading and Unloading are selected -> (First Item Total + Second Item Total) × 2
  // Scenario 4: Neither checkbox is selected -> ₹0
  useEffect(() => {
    if (!isCreateOpen && !isEditOpen) return;
    const multiplier = (isLoadingSelected && isUnloadingSelected) ? 2 : (isLoadingSelected || isUnloadingSelected) ? 1 : 0;
    const calculatedCharge = multiplier > 0 ? (materialItemsTotal * multiplier).toFixed(2) : '';
    setForm((prev) => {
      if (prev.loading_or_unloading_charge_at_godown === calculatedCharge) return prev;
      return {
        ...prev,
        loading_or_unloading_charge_at_godown: calculatedCharge,
      };
    });
  }, [materialItemsTotal, isLoadingSelected, isUnloadingSelected, isCreateOpen, isEditOpen]);

  // Automatic Total Deposit Calculation
  // Total Deposit Amount = Material Items Total + Loading / Unloading Charge + Transport Taken / Return Charge
  useEffect(() => {
    if (!isCreateOpen && !isEditOpen) return;
    const loadingCharge = parseFloat(form.loading_or_unloading_charge_at_godown) || 0;
    const transportCharge = parseFloat(form.transport_taken_or_return) || 0;
    const total = materialItemsTotal + loadingCharge + transportCharge;
    const calculatedDeposit = total > 0 ? total.toFixed(2) : '';
    setForm((prev) => {
      if (prev.total_deposit_amount === calculatedDeposit) return prev;
      return {
        ...prev,
        total_deposit_amount: calculatedDeposit,
      };
    });
  }, [materialItemsTotal, form.loading_or_unloading_charge_at_godown, form.transport_taken_or_return, isCreateOpen, isEditOpen]);

  // ==========================================
  // ITEMS ROW ACTIONS
  // ==========================================
  const handleAddItemRow = () => {
    setItems((prev) => {
      const currentList = Array.isArray(prev) && prev.length > 0 ? prev : [createEmptyItem()];
      return [...currentList, createEmptyItem()];
    });
  };

  const handleRemoveItemRow = (indexToRemove) => {
    setItems((prev) => {
      if (!Array.isArray(prev) || prev.length <= 1) {
        // Reset single item row to empty rather than leaving table empty
        return [createEmptyItem()];
      }
      return prev.filter((_, idx) => idx !== indexToRemove);
    });
  };

  const handleItemChange = (index, field, value) => {
    setItems((prev) => {
      const currentList = Array.isArray(prev) && prev.length > 0 ? [...prev] : [createEmptyItem()];
      const item = { ...currentList[index] };

      if (field === 'material_id') {
        item.material_id = value;
        const selectedMat = materials.find((m) => String(m.id) === String(value));
        if (selectedMat) {
          item.material_name = selectedMat.material_name;
          // Auto-populate rate from material's per_day_rate or fallback
          const defaultRate =
            selectedMat.per_day_rate !== undefined && selectedMat.per_day_rate !== null
              ? String(selectedMat.per_day_rate)
              : '';
          item.rate = defaultRate;
          if (!item.qty || parseInt(item.qty, 10) <= 0) {
            item.qty = '1';
          }
          if (!item.days || parseInt(item.days, 10) <= 0) {
            item.days = '30';
          }
          item.amount = calculateItemAmount(item.qty, defaultRate, item.days);
        } else {
          item.material_id = '';
          item.material_name = '';
          item.rate = '';
          item.amount = '0.00';
        }
      } else {
        const cleanVal = (field === 'rate')
          ? sanitizeDecimal(value)
          : (field === 'qty' || field === 'days')
            ? String(value).replace(/\D/g, '')
            : value;
        item[field] = cleanVal;
        if (field === 'qty' || field === 'rate' || field === 'days') {
          item.amount = calculateItemAmount(
            field === 'qty' ? cleanVal : item.qty,
            field === 'rate' ? cleanVal : item.rate,
            field === 'days' ? cleanVal : item.days
          );
        }
      }

      currentList[index] = item;
      return currentList;
    });
  };

  // ==========================================
  // FORM VALIDATION
  // ==========================================
  const validateForm = () => {
    const errors = {};
    const trimmedCustomer = form.customer_name?.trim();
    if (!trimmedCustomer) {
      errors.customer_name = 'Customer Name is required. Please select a party from the dropdown list.';
    } else {
      const isAvailable = partyNames.some(
        (p) => p.toLowerCase() === trimmedCustomer.toLowerCase()
      );
      if (!isAvailable) {
        errors.customer_name = 'Custom customer names are not allowed. Please select an existing party from the dropdown list.';
      }
    }

    if (!items || items.length === 0) {
      errors.items = 'At least one material item is required.';
    } else {
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (!it.material_id) {
          errors.items = `Please select a material for item row #${i + 1}.`;
          break;
        }
        const qtyNum = parseInt(it.qty, 10);
        if (isNaN(qtyNum) || qtyNum <= 0) {
          errors.items = `Quantity for item #${i + 1} must be an integer greater than 0.`;
          break;
        }
        const rateNum = parseFloat(it.rate);
        if (isNaN(rateNum) || rateNum < 0) {
          errors.items = `Rate for item #${i + 1} must be a valid non-negative number.`;
          break;
        }
        const daysNum = parseInt(it.days, 10);
        if (isNaN(daysNum) || daysNum < 0) {
          errors.items = `Days for item #${i + 1} must be a valid non-negative integer.`;
          break;
        }
      }
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  // ==========================================
  // ACTION: CREATE
  // ==========================================
  const handleOpenCreate = () => {
    if (!canCreate) return;
    if (materials.length === 0) {
      fetchMaterials();
    }
    fetchPartyNames();
    setForm({
      ...initialQuotationForm,
      date: getCurrentLocalDateTime(),
    });
    setFormErrors({});
    setItems([createEmptyItem()]);
    setIsLoadingSelected(false);
    setIsUnloadingSelected(false);
    setComboboxOpen(false);
    setHighlightedIndex(-1);
    setSiteComboboxOpen(false);
    setSiteHighlightedIndex(-1);
    setSitesList([]);
    setIsCreateOpen(true);
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    if (!validateForm()) return;

    // Strict validation: Verify customer_name exists in partyNames
    const matchedParty = partyNames.find(
      (p) => p.toLowerCase() === form.customer_name.trim().toLowerCase()
    );
    if (!matchedParty) {
      setFormErrors((prev) => ({
        ...prev,
        customer_name: 'Custom customer names are not allowed. Please select an existing party from the dropdown list.',
      }));
      showToast('Please select an existing party from the dropdown list.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      let finalPartyId = form.party_id;
      if (!finalPartyId && matchedParty) {
        finalPartyId = partiesMap[matchedParty.toLowerCase()]?.id;
      }

      let finalSiteId = form.site_id;
      if (!finalSiteId && form.site_address && sitesList.length > 0) {
        const found = sitesList.find((s) => s.formattedAddress.toLowerCase() === form.site_address.trim().toLowerCase());
        if (found) finalSiteId = found.id;
      }
      if (!finalSiteId && sitesList.length > 0) {
        finalSiteId = sitesList[0].id;
      }

      const payload = {
        party_id: finalPartyId || undefined,
        site_id: finalSiteId || undefined,
        customer_name: matchedParty,
        customer_address: form.customer_address.trim() || null,
        project_name: form.project_name.trim() || null,
        site_address: form.site_address.trim() || null,
        loading_or_unloading_charge_at_godown: parseFloat(form.loading_or_unloading_charge_at_godown) || 0,
        transport_taken_or_return: parseFloat(form.transport_taken_or_return) || 0,
        total_deposit_amount: parseFloat(form.total_deposit_amount) || 0,
        notes: form.notes?.trim() || null,
        date: form.date ? toMySqlDateTime(form.date) : toMySqlDateTime(getCurrentLocalDateTime()),
        items: items.map((it) => ({
          id: it.db_id || null,
          material_id: Number(it.material_id),
          qty: parseInt(it.qty, 10) || 0,
          rate: parseFloat(it.rate) || 0,
          days: parseInt(it.days, 10) || 0,
          amount: parseFloat(it.amount) || 0,
          remarks: it.remarks.trim() || null,
        })),
      };

      const res = await fetch('/api/quotations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast(data.message || 'Failed to create quotation.', 'error');
        return;
      }

      setIsCreateOpen(false);
      showToast(`Quotation ${data.quotation?.id} created successfully!`, 'success');
      await fetchQuotations();
    } catch (err) {
      console.error('Error creating quotation:', err);
      showToast('Network error while creating quotation.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // ==========================================
  // ACTION: EDIT
  // ==========================================
  const handleOpenEdit = async (quotation) => {
    if (!canEdit) return;
    setActiveQuotation(quotation);
    setFormErrors({});
    if (materials.length === 0) {
      fetchMaterials();
    }
    fetchPartyNames();
    setComboboxOpen(false);
    setHighlightedIndex(-1);
    setSiteComboboxOpen(false);
    setSiteHighlightedIndex(-1);
    // Pre-initialize with one empty item row as guarantee
    setItems([createEmptyItem()]);
    setIsLoadingSelected(false);
    setIsUnloadingSelected(false);
    setIsEditOpen(true);
    setSubmitting(true);

    try {
      // Fetch fresh complete details with items
      const res = await fetch(`/api/quotations/${quotation.id}`);
      const data = await res.json();

      if (data.success && data.quotation) {
        const q = data.quotation;
        const dateVal = toDateTimeLocalValue(q.date);

        const savedLoading = parseFloat(q.loading_or_unloading_charge_at_godown) || 0;
        const rawItems = Array.isArray(q.items) && q.items.length > 0 ? q.items : [];
        const it1Total = (parseInt(rawItems[0]?.qty, 10) || 0) * (parseFloat(rawItems[0]?.rate) || 0) * (parseInt(rawItems[0]?.days, 10) || 0);
        const it2Total = rawItems.length > 1
          ? (parseInt(rawItems[1]?.qty, 10) || 0) * (parseFloat(rawItems[1]?.rate) || 0) * (parseInt(rawItems[1]?.days, 10) || 0)
          : 0;
        const qMatTotal = it1Total + it2Total;

        if (qMatTotal > 0 && Math.abs(savedLoading - qMatTotal * 2) < 0.05) {
          setIsLoadingSelected(true);
          setIsUnloadingSelected(true);
        } else if (qMatTotal > 0 && Math.abs(savedLoading - qMatTotal) < 0.05) {
          setIsLoadingSelected(true);
          setIsUnloadingSelected(false);
        } else if (savedLoading > 0) {
          setIsLoadingSelected(true);
          setIsUnloadingSelected(false);
        } else {
          setIsLoadingSelected(false);
          setIsUnloadingSelected(false);
        }

        setForm({
          id: q.id,
          date: dateVal,
          customer_name: q.customer_name || '',
          party_id: q.party_id || null,
          customer_address: q.customer_address || '',
          project_name: q.project_name || '',
          site_address: q.site_address || '',
          site_id: q.site_id || null,
          loading_or_unloading_charge_at_godown:
            q.loading_or_unloading_charge_at_godown && parseFloat(q.loading_or_unloading_charge_at_godown) > 0
              ? String(q.loading_or_unloading_charge_at_godown)
              : '',
          transport_taken_or_return:
            q.transport_taken_or_return && parseFloat(q.transport_taken_or_return) > 0
              ? String(q.transport_taken_or_return)
              : '',
          total_deposit_amount:
            (q.total_deposit_amount && parseFloat(q.total_deposit_amount) > 0)
              ? String(q.total_deposit_amount)
              : (q.total_deposite_amount && parseFloat(q.total_deposite_amount) > 0)
                ? String(q.total_deposite_amount)
                : '',
          notes: q.notes || '',
        });

        // Fetch sites for this customer
        if (q.party_id) {
          fetchSitesForParty(q.party_id);
        } else if (q.customer_name) {
          const p = partiesMap[q.customer_name.trim().toLowerCase()];
          if (p?.id) {
            fetchSitesForParty(p.id);
          } else {
            fetch(`/api/parties?name=${encodeURIComponent(q.customer_name.trim())}`)
              .then((res) => res.json())
              .then((pData) => {
                if (pData.success && pData.party?.id) {
                  fetchSitesForParty(pData.party.id);
                }
              })
              .catch(console.error);
          }
        }

        if (rawItems.length > 0) {
          setItems(
            rawItems.map((it) => {
              const qtyStr = it.qty !== undefined && it.qty !== null ? String(parseInt(it.qty, 10) || 1) : '1';
              const rateStr = it.rate && parseFloat(it.rate) > 0 ? String(it.rate) : '';
              const daysStr = it.days !== undefined && it.days !== null ? String(it.days) : '30';
              return {
                id: it.id || Date.now() + Math.random(),
                db_id: it.id || null,
                material_id: String(it.material_id),
                material_name: it.material_name || '',
                qty: qtyStr,
                rate: rateStr,
                days: daysStr,
                amount: calculateItemAmount(qtyStr, rateStr, daysStr),
                remarks: it.remarks || '',
              };
            })
          );
        } else {
          setItems([createEmptyItem()]);
        }
      } else {
        showToast(data.message || 'Failed to load quotation details.', 'error');
      }
    } catch (err) {
      console.error('Error opening edit quotation:', err);
      showToast('Network error while loading quotation details.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!validateForm() || !activeQuotation) return;

    // Strict validation: Verify customer_name exists in partyNames
    const matchedParty = partyNames.find(
      (p) => p.toLowerCase() === form.customer_name.trim().toLowerCase()
    );
    if (!matchedParty) {
      setFormErrors((prev) => ({
        ...prev,
        customer_name: 'Custom customer names are not allowed. Please select an existing party from the dropdown list.',
      }));
      showToast('Please select an existing party from the dropdown list.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      let finalPartyId = form.party_id;
      if (!finalPartyId && matchedParty) {
        finalPartyId = partiesMap[matchedParty.toLowerCase()]?.id;
      }

      let finalSiteId = form.site_id;
      if (!finalSiteId && form.site_address && sitesList.length > 0) {
        const found = sitesList.find((s) => s.formattedAddress.toLowerCase() === form.site_address.trim().toLowerCase());
        if (found) finalSiteId = found.id;
      }
      if (!finalSiteId && sitesList.length > 0) {
        finalSiteId = sitesList[0].id;
      }

      const payload = {
        party_id: finalPartyId || undefined,
        site_id: finalSiteId || undefined,
        customer_name: matchedParty,
        customer_address: form.customer_address.trim() || null,
        project_name: form.project_name.trim() || null,
        site_address: form.site_address.trim() || null,
        loading_or_unloading_charge_at_godown: parseFloat(form.loading_or_unloading_charge_at_godown) || 0,
        transport_taken_or_return: parseFloat(form.transport_taken_or_return) || 0,
        total_deposit_amount: parseFloat(form.total_deposit_amount) || 0,
        notes: form.notes?.trim() || null,
        date: form.date ? toMySqlDateTime(form.date) : undefined,
        items: items.map((it) => ({
          id: it.db_id || null,
          material_id: Number(it.material_id),
          qty: parseInt(it.qty, 10) || 0,
          rate: parseFloat(it.rate) || 0,
          days: parseInt(it.days, 10) || 0,
          amount: parseFloat(it.amount) || 0,
          remarks: it.remarks.trim() || null,
        })),
      };

      const res = await fetch(`/api/quotations/${activeQuotation.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast(data.message || 'Failed to update quotation.', 'error');
        return;
      }

      setIsEditOpen(false);
      showToast(`Quotation ${activeQuotation.id} updated successfully!`, 'success');
      await fetchQuotations();
    } catch (err) {
      console.error('Error updating quotation:', err);
      showToast('Network error while updating quotation.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // ==========================================
  // ACTION: DELETE
  // ==========================================
  const handleOpenDelete = (quotation) => {
    if (!canDelete) return;
    setActiveQuotation(quotation);
    setIsDeleteOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!activeQuotation) return;

    setSubmitting(true);
    try {
      const res = await fetch(`/api/quotations/${activeQuotation.id}`, {
        method: 'DELETE',
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast(data.message || 'Failed to delete quotation.', 'error');
        return;
      }

      setIsDeleteOpen(false);
      showToast(`Quotation ${activeQuotation.id} deleted successfully.`, 'success');
      await fetchQuotations();
    } catch (err) {
      console.error('Error deleting quotation:', err);
      showToast('Network error while deleting quotation.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // ==========================================
  // ACTION: DOWNLOAD PDF
  // ==========================================
  const handleDownloadPdf = async (quotation) => {
    const qNum = quotation.id;
    try {
      setDownloadingId(qNum);
      const res = await fetch(`/api/quotations/${qNum}/pdf`);
      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.message || 'Failed to generate PDF.');
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Quotation_${qNum}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);

      showToast(`Quotation ${qNum} PDF downloaded successfully!`, 'success');
    } catch (err) {
      console.error('Error downloading PDF:', err);
      showToast(err.message || 'Error downloading PDF.', 'error');
    } finally {
      setDownloadingId(null);
    }
  };

  // ==========================================
  // ACTION: VIEW QUOTATION (READ-ONLY)
  // ==========================================
  const handleOpenView = async (quotation) => {
    setActiveQuotation(quotation);
    setIsViewOpen(true);
    setViewLoading(true);

    try {
      const res = await fetch(`/api/quotations/${quotation.id}`);
      const data = await res.json();
      if (data.success && data.quotation) {
        setActiveQuotation(data.quotation);
      }
    } catch (err) {
      console.error('Error viewing quotation:', err);
    } finally {
      setViewLoading(false);
    }
  };

  // ==========================================
  // RENDER
  // ==========================================
  return (
    <div className="ps-management-container">
      {/* Toast Notification */}
      <ToastNotification notification={notification} onClose={() => setNotification(null)} />

      {/* Main Quotations Section */}
      <section className="ps-table-section" aria-labelledby="quotations-heading">
        <div className="ps-section-top-block" style={{ gap: 10 }}>
          <div className="saas-page-header">
            <div className="saas-page-header-left">
              <div className="ps-title-row">
                <div className="ps-icon-badge" style={{ background: '#eff6ff', color: '#1d63eb' }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <polyline points="14 2 14 8 20 8" />
                    <line x1="16" y1="13" x2="8" y2="13" />
                    <line x1="16" y1="17" x2="8" y2="17" />
                    <polyline points="10 9 9 9 8 9" />
                  </svg>
                </div>
                <h2 id="quotations-heading" className="ps-section-title">
                  <span>Quotations</span>
                  <span className="saas-count-pill">{quotations.length}</span>
                </h2>
              </div>

              <p className="ps-instruction-text">
                Manage customer centering material rental quotations, calculate charges, and download official PDF quotations.
              </p>
            </div>

            {canCreate && (
              <button
                type="button"
                className="btn-primary ps-action-btn"
                onClick={handleOpenCreate}
                id="create-quotation-btn"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                <span>Create Quotation</span>
              </button>
            )}
          </div>

          {/* Search Bar + Reset Button */}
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
                placeholder="Search Quotations (Quotation Number, Customer, Project, Site)..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search Quotations"
                id="quotations-search-input"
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

        {/* Quotations Table Card */}
        <div className="ps-fixed-table-card">
          {loading ? (
            <div className="um-loading-state">
              <div className="spinner spinner-primary" style={{ width: 28, height: 28 }} />
              <span>Loading quotations...</span>
            </div>
          ) : filteredQuotations.length === 0 ? (
            <div className="um-empty-state">
              <div className="um-empty-icon-wrap">
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                </svg>
              </div>
              <h3 className="um-empty-title">
                {search ? 'No quotations match your search' : 'No quotations created yet'}
              </h3>
              <p className="um-empty-desc">
                {search
                  ? `No quotation records found matching "${search}". Try searching by customer, project, or quotation number.`
                  : 'Start by creating your first rental quotation using the "Create Quotation" button above.'}
              </p>
              {!search && canCreate && (
                <button type="button" className="btn-primary" onClick={handleOpenCreate}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                  <span>Create Your First Quotation</span>
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="saas-desktop-table-wrap">
                <div className="ps-table-scroll-container">
                  <table className="um-table" id="quotations-data-table">
                    <thead>
                      <tr>
                        <th style={{ width: 110 }}>Quotation No</th>
                        <th style={{ width: 160 }}>Date &amp; Time</th>
                        <th>Customer Name</th>
                        <th>Project Name</th>
                        <th>Site Address</th>
                        <th style={{ textAlign: 'right', width: 150 }}>Taxable Amount</th>
                        <th style={{ textAlign: 'right', width: 150 }}>Deposit Amount</th>
                        <th style={{ textAlign: 'right', width: 160 }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedQuotations.map((q) => (
                        <tr key={q.id} className="ps-table-row" id={`quotation-row-${q.id}`}>
                          {/* Quotation Number */}
                          <td>
                            <span className="quotation-number-badge">
                              {q.id}
                            </span>
                          </td>

                          {/* Date & Time */}
                          <td>
                            <span className="ps-info-text" style={{ fontSize: '0.84rem' }}>
                              {formatDateTime(q.date)}
                            </span>
                          </td>

                          {/* Customer Name */}
                          <td>
                            <div className="ps-name-cell">
                              <span className="ps-party-name" style={{ fontWeight: 600 }}>
                                {q.customer_name}
                              </span>
                              {q.items_count !== undefined && (
                                <span className="ps-tag tag-unregistered" style={{ alignSelf: 'flex-start', fontSize: '0.72rem' }}>
                                  {q.items_count} Item{q.items_count === 1 ? '' : 's'}
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Project Name */}
                          <td>
                            <span className="ps-info-text">
                              {q.project_name || <span className="text-muted">—</span>}
                            </span>
                          </td>

                          {/* Site Address */}
                          <td>
                            <span className="ps-place-text" style={{ maxWidth: 220, display: 'inline-block' }}>
                              {q.site_address || <span className="text-muted">—</span>}
                            </span>
                          </td>

                          {/* Taxable Amount */}
                          <td style={{ textAlign: 'right' }}>
                            <span style={{ fontWeight: 700, color: 'var(--slate-700)', fontFamily: 'monospace, var(--font-sans)' }}>
                              {formatCurrency(calculateTaxableAmount(q))}
                            </span>
                          </td>

                          {/* Total Deposit Amount */}
                          <td style={{ textAlign: 'right' }}>
                            <span style={{ fontWeight: 700, color: 'var(--slate-800)', fontFamily: 'monospace, var(--font-sans)' }}>
                              {formatCurrency(q.total_deposit_amount || q.total_deposite_amount || 0)}
                            </span>
                          </td>

                          {/* Actions */}
                          <td style={{ textAlign: 'right' }}>
                            <div className="um-actions-cell" style={{ justifyContent: 'flex-end', gap: '6px' }}>
                              <button
                                type="button"
                                className="um-action-btn view-btn"
                                title={`View Quotation ${q.id}`}
                                onClick={() => handleOpenView(q)}
                                id={`view-quotation-${q.id}`}
                                aria-label={`View Quotation ${q.id}`}
                              >
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                                  <circle cx="12" cy="12" r="3" />
                                </svg>
                              </button>

                              <button
                                type="button"
                                className="um-action-btn pdf-btn"
                                title={`Download PDF for Quotation ${q.id}`}
                                onClick={() => handleDownloadPdf(q)}
                                disabled={downloadingId === q.id}
                                id={`download-pdf-${q.id}`}
                                aria-label={`Download PDF Quotation ${q.id}`}
                              >
                                {downloadingId === q.id ? (
                                  <div className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} />
                                ) : (
                                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                    <polyline points="7 10 12 15 17 10" />
                                    <line x1="12" y1="15" x2="12" y2="3" />
                                  </svg>
                                )}
                              </button>

                              {canEdit && (
                                <button
                                  type="button"
                                  className="um-action-btn edit-btn"
                                  title={`Edit Quotation ${q.id}`}
                                  onClick={() => handleOpenEdit(q)}
                                  id={`edit-quotation-${q.id}`}
                                  aria-label={`Edit Quotation ${q.id}`}
                                >
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                                  </svg>
                                </button>
                              )}

                              {canDelete && (
                                <button
                                  type="button"
                                  className="um-action-btn delete-btn"
                                  title={`Delete Quotation ${q.id}`}
                                  onClick={() => handleOpenDelete(q)}
                                  id={`delete-quotation-${q.id}`}
                                  aria-label={`Delete Quotation ${q.id}`}
                                >
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <polyline points="3 6 5 6 21 6" />
                                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                                    <line x1="10" y1="11" x2="10" y2="17" />
                                    <line x1="14" y1="11" x2="14" y2="17" />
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
                {paginatedQuotations.map((q) => (
                  <div key={`mobile-quotation-${q.id}`} className="saas-mobile-card">
                    <div className="saas-mobile-card-top">
                      <span className="saas-mobile-id-badge">
                        # {q.id}
                      </span>

                      <div className="saas-mobile-card-actions">
                        <button
                          type="button"
                          className="um-action-btn view-btn"
                          title={`View Quotation ${q.id}`}
                          onClick={() => handleOpenView(q)}
                          aria-label={`View Quotation ${q.id}`}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                            <circle cx="12" cy="12" r="3" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          className="um-action-btn pdf-btn"
                          title={`Download PDF for Quotation ${q.id}`}
                          onClick={() => handleDownloadPdf(q)}
                          disabled={downloadingId === q.id}
                          aria-label={`Download PDF Quotation ${q.id}`}
                        >
                          {downloadingId === q.id ? (
                            <div className="spinner" style={{ width: 12, height: 12, borderWidth: 2 }} />
                          ) : (
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                              <polyline points="7 10 12 15 17 10" />
                              <line x1="12" y1="15" x2="12" y2="3" />
                            </svg>
                          )}
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            className="um-action-btn edit-btn"
                            title={`Edit Quotation ${q.id}`}
                            onClick={() => handleOpenEdit(q)}
                            aria-label={`Edit Quotation ${q.id}`}
                          >
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                              <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                            </svg>
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            className="um-action-btn delete-btn"
                            title={`Delete Quotation ${q.id}`}
                            onClick={() => handleOpenDelete(q)}
                            aria-label={`Delete Quotation ${q.id}`}
                          >
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="3 6 5 6 21 6" />
                              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                            </svg>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="saas-mobile-card-lines">
                      <div className="saas-mobile-card-line" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontWeight: 700, color: '#0f172a' }}>{q.customer_name}</span>
                        {q.items_count !== undefined && (
                          <span className="saas-inline-pill">
                            {q.items_count} Item{q.items_count === 1 ? '' : 's'}
                          </span>
                        )}
                      </div>

                      {q.project_name && (
                        <div className="saas-mobile-card-line" style={{ color: '#475569' }}>
                          <span style={{ fontWeight: 600 }}>Project:</span> {q.project_name}
                        </div>
                      )}

                      {q.site_address && (
                        <div className="saas-mobile-card-line">
                          <svg className="saas-mobile-card-line-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                            <circle cx="12" cy="10" r="3" />
                          </svg>
                          <span>{q.site_address}</span>
                        </div>
                      )}

                      <div className="saas-mobile-card-footer">
                        <span style={{ fontSize: '0.78rem', color: '#64748b' }}>
                          {formatDateTime(q.date)} · Taxable {formatCurrency(calculateTaxableAmount(q))}
                        </span>
                        <span className="saas-mobile-amount">
                          {formatCurrency(q.total_deposit_amount || q.total_deposite_amount || 0)}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <TablePaginationBar
                totalItems={filteredQuotations.length}
                currentPage={safeCurrentPage}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
                onPageSizeChange={setPageSize}
                itemLabel="entries"
              />
            </>
          )}
        </div>
      </section>

      {/* ========================================== */}
      {/* MODAL: CREATE / EDIT QUOTATION             */}
      {/* ========================================== */}
      {(isCreateOpen || isEditOpen) && (
        <div
          className="um-modal-backdrop"
          onClick={() => !submitting && (isCreateOpen ? setIsCreateOpen(false) : setIsEditOpen(false))}
        >
          <div
            className="um-modal-dialog modal-quotation"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="quotation-modal-title"
          >
            {/* Modal Header */}
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <polyline points="14 2 14 8 20 8" />
                    <line x1="16" y1="13" x2="8" y2="13" />
                    <line x1="16" y1="17" x2="8" y2="17" />
                  </svg>
                </div>
                <div>
                  <h3 id="quotation-modal-title" className="um-modal-title">
                    {isEditOpen ? `Edit Quotation ${form.id}` : 'Create New Quotation'}
                  </h3>
                  <p className="um-modal-subtitle">
                    {isEditOpen
                      ? 'Update customer details, charges, and quotation material items'
                      : 'Fill in quotation details and add material rental items'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => !submitting && (isCreateOpen ? setIsCreateOpen(false) : setIsEditOpen(false))}
                aria-label="Close dialog"
                disabled={submitting}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={isEditOpen ? handleEditSubmit : handleCreateSubmit}>
              <div className="um-modal-body" style={{ maxHeight: 'calc(88vh - 120px)', overflowY: 'auto' }}>
                {formErrors.items && (
                  <div className="profile-toast-error" style={{ padding: '10px 14px', borderRadius: 8, marginBottom: 14, fontSize: '0.85rem' }}>
                    {formErrors.items}
                  </div>
                )}

                {/* Top Meta Bar: Quotation Number & Date/Time */}
                <div
                  className="um-form-grid-2"
                  style={{
                    gap: 14,
                    marginBottom: 16,
                    background: '#f8fafc',
                    padding: '12px 16px',
                    borderRadius: 10,
                    border: '1px solid #e2e8f0',
                  }}
                >
                  <div className="um-form-group" style={{ marginBottom: 0 }}>
                    <label className="um-form-label" style={{ fontSize: '0.8rem', color: '#64748b' }}>
                      Quotation Number
                      <span className="optional-badge">
                        {isEditOpen ? 'Auto-assigned' : 'Auto-generated on save'}
                      </span>
                    </label>
                    <input
                      type="text"
                      className="um-form-input no-icon"
                      value={isEditOpen ? form.id : 'Auto-generated on save'}
                      readOnly
                      disabled
                      style={{
                        background: '#ffffff',
                        color: '#334155',
                        height: 38,
                        fontSize: '0.9rem',
                        fontWeight: 700,
                      }}
                    />
                  </div>

                  <div className="um-form-group" style={{ marginBottom: 0 }}>
                    <label className="um-form-label" style={{ fontSize: '0.8rem', color: '#64748b' }}>
                      Date &amp; Time
                      <span className="optional-badge">Auto-populated</span>
                    </label>
                    <input
                      type="datetime-local"
                      className="um-form-input no-icon"
                      value={form.date}
                      onChange={(e) => setForm({ ...form, date: e.target.value })}
                      style={{ background: '#ffffff', height: 38, fontSize: '0.88rem' }}
                    />
                  </div>
                </div>

                {/* 1. Customer Name & 2. Project Name */}
                <div className="um-form-grid-2" style={{ gap: 14, marginBottom: 14 }}>
                  {/* 1. Customer Name (Searchable, Editable Combobox) */}
                  <div className="um-form-group combobox-container" ref={comboboxRef} style={{ position: 'relative' }}>
                    <label className="um-form-label" htmlFor="quotation-customer-name-input">
                      Customer Name
                      <span className="required-badge">* Required</span>
                      {partiesLoading && (
                        <span style={{ fontSize: '0.74rem', color: '#0284c7', marginLeft: 8, fontWeight: 500, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <div className="spinner spinner-primary" style={{ width: 11, height: 11, borderWidth: 1.5 }} />
                          Loading parties...
                        </span>
                      )}
                    </label>

                    <div style={{ position: 'relative', width: '100%', display: 'flex', alignItems: 'center' }}>
                      <input
                        id="quotation-customer-name-input"
                        type="text"
                        role="combobox"
                        aria-autocomplete="list"
                        aria-expanded={comboboxOpen}
                        aria-haspopup="listbox"
                        autoComplete="off"
                        className={`um-form-input no-icon ${formErrors.customer_name ? 'has-error' : ''}`}
                        style={{
                          paddingRight: form.customer_name ? '60px' : '36px',
                        }}
                        placeholder={partiesLoading ? "Loading parties..." : "Search or select customer party..."}
                        value={form.customer_name}
                        onChange={handleCustomerNameChange}
                        onFocus={() => {
                          setComboboxOpen(true);
                          setHighlightedIndex(-1);
                        }}
                        onBlur={handleCustomerNameBlur}
                        onKeyDown={handleCustomerNameKeyDown}
                        required
                      />

                      <div style={{ position: 'absolute', right: '8px', display: 'flex', alignItems: 'center', gap: '2px' }}>
                        {form.customer_name && (
                          <button
                            type="button"
                            className="combobox-clear-btn"
                            title="Clear selection"
                            aria-label="Clear selection"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              selectedPartyIdRef.current = null;
                              customerNameValRef.current = '';
                              setForm((prev) => ({
                                ...prev,
                                customer_name: '',
                                party_id: null,
                                customer_address: '',
                                site_address: '',
                                site_id: null,
                              }));
                              setSitesList([]);
                              setComboboxOpen(true);
                              setHighlightedIndex(-1);
                            }}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              cursor: 'pointer',
                              padding: '4px',
                              color: '#94a3b8',
                              display: 'flex',
                              alignItems: 'center',
                              borderRadius: '4px',
                            }}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                              <line x1="18" y1="6" x2="6" y2="18" />
                              <line x1="6" y1="6" x2="18" y2="18" />
                            </svg>
                          </button>
                        )}

                        <button
                          type="button"
                          className="combobox-toggle-btn"
                          title={comboboxOpen ? "Close list" : "Open party list"}
                          aria-label={comboboxOpen ? "Close list" : "Open party list"}
                          tabIndex={-1}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setComboboxOpen((prev) => !prev);
                          }}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            cursor: 'pointer',
                            padding: '4px',
                            color: '#64748b',
                            display: 'flex',
                            alignItems: 'center',
                            borderRadius: '4px',
                          }}
                        >
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            style={{
                              transform: comboboxOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                              transition: 'transform 0.15s ease',
                            }}
                          >
                            <polyline points="6 9 12 15 18 9" />
                          </svg>
                        </button>
                      </div>
                    </div>

                    {/* Dropdown Options List */}
                    {comboboxOpen && (
                      <div
                        className="combobox-dropdown-menu"
                        role="listbox"
                        style={{
                          position: 'absolute',
                          top: 'calc(100% + 4px)',
                          left: 0,
                          right: 0,
                          background: '#ffffff',
                          borderRadius: '8px',
                          border: '1.5px solid #cbd5e1',
                          boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.12), 0 8px 10px -6px rgba(0, 0, 0, 0.08)',
                          zIndex: 1050,
                          maxHeight: '220px',
                          overflowY: 'auto',
                          padding: '4px 0',
                        }}
                      >
                        {filteredPartyOptions.length > 0 ? (
                          filteredPartyOptions.map((party, idx) => {
                            const partyName = party.party_name;
                            const isSelected = form.party_id
                              ? String(form.party_id) === String(party.id)
                              : form.customer_name?.trim().toLowerCase() === partyName.toLowerCase();
                            const isHighlighted = idx === highlightedIndex;
                            const isDuplicate = duplicatePartyNames.has(partyName.toLowerCase());
                            const duplicateHint = isDuplicate
                              ? [party.place, party.mobile].filter(Boolean).join(' • ') || `ID #${party.id}`
                              : '';

                            return (
                              <div
                                key={party.id || `${partyName}-${idx}`}
                                role="option"
                                aria-selected={isSelected}
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  handleSelectParty(party);
                                }}
                                onMouseEnter={() => setHighlightedIndex(idx)}
                                style={{
                                  padding: '8px 14px',
                                  fontSize: '0.88rem',
                                  color: isSelected ? '#1d4ed8' : '#1e293b',
                                  fontWeight: isSelected ? 600 : 400,
                                  background: isHighlighted ? '#f1f5f9' : isSelected ? '#eff6ff' : 'transparent',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 8,
                                  transition: 'background 0.1s ease',
                                }}
                              >
                                <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                                  <span>{partyName}</span>
                                  {duplicateHint && (
                                    <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 400 }}>
                                      ({duplicateHint})
                                    </span>
                                  )}
                                </span>
                                {isSelected && (
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                                    <polyline points="20 6 9 17 4 12" />
                                  </svg>
                                )}
                              </div>
                            );
                          })
                        ) : (
                          <div style={{ padding: '12px 14px', textAlign: 'center', color: '#64748b', fontSize: '0.84rem' }}>
                            {partyOptions.length === 0 && !partiesLoading ? (
                              <span>No parties available in database. Please create a party first.</span>
                            ) : (
                              <>
                                <span style={{ display: 'block', fontWeight: 600, color: '#e11d48', marginBottom: 2 }}>
                                  No matching party found
                                </span>
                                <span style={{ fontSize: '0.78rem', color: '#64748b' }}>
                                  Custom customer names are not allowed. Please select an existing party.
                                </span>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {formErrors.customer_name && (
                      <span className="um-input-error">{formErrors.customer_name}</span>
                    )}
                  </div>

                  {/* 2. Project Name */}
                  <div className="um-form-group">
                    <label className="um-form-label">
                      Project Name
                      <span className="optional-badge">Optional</span>
                    </label>
                    <input
                      type="text"
                      className="um-form-input no-icon"
                      placeholder="e.g., India Mall"
                      value={form.project_name}
                      onChange={(e) => setForm({ ...form, project_name: e.target.value })}
                      maxLength={150}
                    />
                  </div>
                </div>

                {/* 3. Customer Address & 4. Site Address */}
                <div className="um-form-grid-2" style={{ gap: 14, marginBottom: 18 }}>
                  {/* 3. Customer Address */}
                  <div className="um-form-group">
                    <label className="um-form-label">
                      Customer Address
                      <span className="optional-badge">Read-only</span>
                    </label>
                    <textarea
                      className="um-form-input no-icon"
                      style={{
                        height: 70,
                        padding: '8px 12px',
                        resize: 'none',
                        backgroundColor: '#f8fafc',
                        color: '#475569',
                        cursor: 'default',
                      }}
                      placeholder="Customer office / billing address..."
                      value={form.customer_address}
                      readOnly
                    />
                  </div>

                  {/* 4. Site Address (Searchable & Filterable ComboBox) */}
                  <div className="um-form-group combobox-container" ref={siteComboboxRef} style={{ position: 'relative' }}>
                    <label className="um-form-label" htmlFor="quotation-site-address-input">
                      Site Address
                      <span className="optional-badge">Optional</span>
                      {sitesLoading && (
                        <span style={{ fontSize: '0.74rem', color: '#0284c7', marginLeft: 8, fontWeight: 500, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <span className="spinner spinner-primary" style={{ width: 11, height: 11, borderWidth: 1.5 }} />
                          Loading sites...
                        </span>
                      )}
                    </label>

                    <div style={{ position: 'relative', width: '100%', display: 'flex', alignItems: 'center' }}>
                      <input
                        id="quotation-site-address-input"
                        type="text"
                        role="combobox"
                        aria-autocomplete="list"
                        aria-expanded={siteComboboxOpen}
                        aria-haspopup="listbox"
                        autoComplete="off"
                        className={`um-form-input no-icon ${formErrors.site_address ? 'has-error' : ''}`}
                        style={{
                          paddingRight: form.site_address ? '60px' : '36px',
                        }}
                        title={form.site_address || ''}
                        placeholder={
                          !form.customer_name
                            ? "Select customer name first..."
                            : sitesLoading
                              ? "Loading sites..."
                              : sitesList.length === 0
                                ? "No sites available for this customer"
                                : "Search or select site address..."
                        }
                        value={form.site_address}
                        onChange={handleSiteAddressChange}
                        onFocus={() => {
                          setSiteComboboxOpen(true);
                          setSiteHighlightedIndex(-1);
                        }}
                        onBlur={handleSiteAddressBlur}
                        onKeyDown={handleSiteAddressKeyDown}
                      />

                      <div style={{ position: 'absolute', right: '8px', display: 'flex', alignItems: 'center', gap: '2px' }}>
                        {form.site_address && (
                          <button
                            type="button"
                            className="combobox-clear-btn"
                            title="Clear site address"
                            aria-label="Clear site address"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setForm((prev) => ({ ...prev, site_address: '', site_id: null }));
                              setSiteComboboxOpen(true);
                              setSiteHighlightedIndex(-1);
                            }}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              cursor: 'pointer',
                              padding: '4px',
                              color: '#94a3b8',
                              display: 'flex',
                              alignItems: 'center',
                              borderRadius: '4px',
                            }}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                              <line x1="18" y1="6" x2="6" y2="18" />
                              <line x1="6" y1="6" x2="18" y2="18" />
                            </svg>
                          </button>
                        )}

                        <button
                          type="button"
                          className="combobox-toggle-btn"
                          title={siteComboboxOpen ? "Close list" : "Open site list"}
                          aria-label={siteComboboxOpen ? "Close list" : "Open site list"}
                          tabIndex={-1}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setSiteComboboxOpen((prev) => !prev);
                          }}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            cursor: 'pointer',
                            padding: '4px',
                            color: '#64748b',
                            display: 'flex',
                            alignItems: 'center',
                            borderRadius: '4px',
                          }}
                        >
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            style={{
                              transform: siteComboboxOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                              transition: 'transform 0.15s ease',
                            }}
                          >
                            <polyline points="6 9 12 15 18 9" />
                          </svg>
                        </button>
                      </div>
                    </div>

                    {/* Dropdown Options List */}
                    {siteComboboxOpen && (
                      <div
                        className="combobox-dropdown-menu"
                        role="listbox"
                        style={{
                          position: 'absolute',
                          top: 'calc(100% + 4px)',
                          left: 0,
                          right: 0,
                          background: '#ffffff',
                          borderRadius: '8px',
                          border: '1.5px solid #cbd5e1',
                          boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.12), 0 8px 10px -6px rgba(0, 0, 0, 0.08)',
                          zIndex: 1050,
                          maxHeight: '220px',
                          overflowY: 'auto',
                          padding: '4px 0',
                        }}
                      >
                        {filteredSiteAddresses.length > 0 ? (
                          filteredSiteAddresses.map((siteItem, idx) => {
                            const isSelected = form.site_address?.trim() === siteItem.formattedAddress;
                            const isHighlighted = idx === siteHighlightedIndex;

                            return (
                              <div
                                key={siteItem.id || idx}
                                role="option"
                                aria-selected={isSelected}
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  handleSelectSiteAddress(siteItem);
                                }}
                                onMouseEnter={() => setSiteHighlightedIndex(idx)}
                                style={{
                                  padding: '8px 14px',
                                  fontSize: '0.86rem',
                                  color: isSelected ? '#1d4ed8' : '#1e293b',
                                  fontWeight: isSelected ? 600 : 400,
                                  background: isHighlighted ? '#f1f5f9' : isSelected ? '#eff6ff' : 'transparent',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 8,
                                  transition: 'background 0.1s ease',
                                  lineHeight: 1.35,
                                }}
                              >
                                <span style={{ wordBreak: 'break-word' }}>{siteItem.formattedAddress}</span>
                                {isSelected && (
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                                    <polyline points="20 6 9 17 4 12" />
                                  </svg>
                                )}
                              </div>
                            );
                          })
                        ) : (
                          <div style={{ padding: '12px 14px', textAlign: 'center', color: '#64748b', fontSize: '0.84rem' }}>
                            {!form.customer_name ? (
                              <span>Please select a Customer Name first to view sites.</span>
                            ) : sitesLoading ? (
                              <span>Loading site addresses...</span>
                            ) : sitesList.length === 0 ? (
                              <span>No sites registered for this customer. You can add sites in the Sites page.</span>
                            ) : (
                              <span>No matching site address found.</span>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {formErrors.site_address && (
                      <span className="um-input-error">{formErrors.site_address}</span>
                    )}
                  </div>
                </div>

                {/* 5. Quotation Material Items Section */}
                <div className="quotation-items-container" style={{ marginBottom: 18, flexShrink: 0 }}>
                  <div className="quotation-items-header">
                    <div className="quotation-items-title">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <polygon points="12 2 2 7 12 12 22 7 12 2" />
                        <polyline points="2 17 12 22 22 17" />
                        <polyline points="2 12 12 17 22 12" />
                      </svg>
                      <span>Quotation Material Items ({items.length})</span>
                    </div>

                    <button
                      type="button"
                      className="btn-add-item-row"
                      onClick={handleAddItemRow}
                      id="add-item-row-btn"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <line x1="12" y1="5" x2="12" y2="19" />
                        <line x1="5" y1="12" x2="19" y2="12" />
                      </svg>
                      <span>Add Item</span>
                    </button>
                  </div>

                  <div className="quotation-items-table-wrap" style={{ minHeight: '140px', overflowX: 'auto', overflowY: 'auto', maxHeight: '420px', width: '100%' }}>
                    <table className="quotation-items-table" style={{ width: '100%', minWidth: '860px', borderCollapse: 'collapse' }}>
                      <thead>
                        <tr>
                          <th style={{ width: 40, textAlign: 'center' }}>#</th>
                          <th style={{ minWidth: 200 }}>Material Name *</th>
                          <th style={{ width: 100 }}>Quantity *</th>
                          <th style={{ width: 110 }}>Rate (₹)</th>
                          <th style={{ width: 90 }}>Days</th>
                          <th style={{ width: 130, textAlign: 'right' }}>Amount (₹)</th>
                          <th style={{ minWidth: 150 }}>Remarks</th>
                          <th style={{ width: 44, textAlign: 'center' }}>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(Array.isArray(items) && items.length > 0 ? items : [createEmptyItem()]).map((it, idx) => (
                          <tr key={it.id || idx}>
                            {/* Row Index */}
                            <td style={{ textAlign: 'center', color: '#64748b', fontWeight: 600 }}>
                              {idx + 1}
                            </td>

                            {/* Material Combobox */}
                            <td>
                              <TableMaterialCombobox
                                value={it.material_id || ''}
                                materialName={it.material_name}
                                materials={sortedMaterials}
                                materialsLoading={materialsLoading}
                                onChange={(newId) => handleItemChange(idx, 'material_id', newId)}
                                placeholder="Search material..."
                                required
                              />
                              {sortedMaterials.length === 0 && !materialsLoading && (
                                <span style={{ fontSize: '0.72rem', color: '#e11d48', display: 'block', marginTop: 2 }}>
                                  No materials found. Add materials first in Materials page.
                                </span>
                              )}
                            </td>

                            {/* Quantity */}
                            <td>
                              <input
                                type="number"
                                step="1"
                                min="1"
                                className="quotation-table-input"
                                placeholder="Qty"
                                value={it.qty ?? '1'}
                                onChange={(e) => handleItemChange(idx, 'qty', e.target.value)}
                                required
                              />
                            </td>

                            {/* Rate */}
                            <td>
                              <input
                                type="text"
                                inputMode="decimal"
                                className="quotation-table-input"
                                placeholder="0.00"
                                value={it.rate || ''}
                                onChange={(e) => handleItemChange(idx, 'rate', sanitizeDecimal(e.target.value))}
                                required
                              />
                            </td>

                            {/* Days */}
                            <td>
                              <input
                                type="number"
                                min="0"
                                step="1"
                                className="quotation-table-input"
                                placeholder="Days"
                                value={it.days ?? '30'}
                                onChange={(e) => handleItemChange(idx, 'days', e.target.value)}
                                required
                              />
                            </td>

                            {/* Calculated Amount */}
                            <td>
                              <span className="quotation-amount-badge">
                                ₹{parseFloat(it.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </span>
                            </td>

                            {/* Remarks */}
                            <td>
                              <input
                                type="text"
                                className="quotation-table-input"
                                placeholder="Optional note..."
                                value={it.remarks || ''}
                                onChange={(e) => handleItemChange(idx, 'remarks', e.target.value)}
                              />
                            </td>

                            {/* Remove Row Button */}
                            <td style={{ textAlign: 'center' }}>
                              <button
                                type="button"
                                className="btn-remove-row"
                                onClick={() => handleRemoveItemRow(idx)}
                                title={items.length > 1 ? "Remove this material item" : "Clear this item"}
                              >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <line x1="18" y1="6" x2="6" y2="18" />
                                  <line x1="6" y1="6" x2="18" y2="18" />
                                </svg>
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Totals Summary Footer */}
                  <div className="quotation-totals-footer" style={{ borderTop: '1px solid #e2e8f0', background: '#f8fafc' }}>
                    <span style={{ fontSize: '0.82rem', color: '#64748b' }}>
                      Calculated as: <code>Item Total = Quantity × Rate × Days</code>
                    </span>

                    <div className="quotation-total-display">
                      <span style={{ fontWeight: 600 }}>Material Items Total:</span>
                      <span className="quotation-total-val">{formatCurrency(materialItemsTotal)}</span>
                    </div>
                  </div>
                </div>

                {/* Additional Charges & Deposit */}
                <div style={{ marginTop: 8, marginBottom: 14 }}>
                  <h4 style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--slate-600)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 10 }}>
                    Additional Charges &amp; Deposit
                  </h4>

                  {/* Loading & Unloading Checkboxes */}
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 20,
                    marginBottom: 14,
                    padding: '10px 14px',
                    background: '#f8fafc',
                    borderRadius: 8,
                    border: '1px solid #e2e8f0',
                    flexWrap: 'wrap'
                  }}>
                    <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#475569' }}>Apply Charges:</span>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.88rem', fontWeight: 600, color: '#1e293b', userSelect: 'none' }}>
                      <input
                        type="checkbox"
                        checked={isLoadingSelected}
                        onChange={(e) => setIsLoadingSelected(e.target.checked)}
                        style={{ width: 17, height: 17, cursor: 'pointer', accentColor: '#2563eb' }}
                      />
                      <span>Loading</span>
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.88rem', fontWeight: 600, color: '#1e293b', userSelect: 'none' }}>
                      <input
                        type="checkbox"
                        checked={isUnloadingSelected}
                        onChange={(e) => setIsUnloadingSelected(e.target.checked)}
                        style={{ width: 17, height: 17, cursor: 'pointer', accentColor: '#2563eb' }}
                      />
                      <span>Unloading</span>
                    </label>
                  </div>

                  <div className="um-form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
                    {/* 6. Loading / Unloading Charge */}
                    <div className="um-form-group">
                      <label className="um-form-label">
                        Loading / Unloading Charge (₹)
                        <span className="optional-badge">Optional</span>
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        className="um-form-input no-icon"
                        placeholder="0.00"
                        value={form.loading_or_unloading_charge_at_godown || ''}
                        onChange={(e) => setForm({ ...form, loading_or_unloading_charge_at_godown: sanitizeDecimal(e.target.value) })}
                      />
                    </div>

                    {/* 7. Transport Taken / Return */}
                    <div className="um-form-group">
                      <label className="um-form-label">
                        Transport Taken / Return (₹)
                        <span className="optional-badge">Optional</span>
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        className="um-form-input no-icon"
                        placeholder="0.00"
                        value={form.transport_taken_or_return || ''}
                        onChange={(e) => setForm({ ...form, transport_taken_or_return: sanitizeDecimal(e.target.value) })}
                      />
                    </div>

                    {/* 8. Total Deposit Amount */}
                    <div className="um-form-group">
                      <label className="um-form-label">
                        Total Deposit Amount (₹)
                        <span className="optional-badge">Optional</span>
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        className="um-form-input no-icon"
                        placeholder="0.00"
                        value={form.total_deposit_amount || ''}
                        onChange={(e) => setForm({ ...form, total_deposit_amount: sanitizeDecimal(e.target.value) })}
                      />
                    </div>
                  </div>
                </div>

                {/* 9. Notes */}
                <div className="um-form-group" style={{ marginTop: 14 }}>
                  <label className="um-form-label">
                    Notes
                    <span className="optional-badge">Optional</span>
                  </label>
                  <textarea
                    className="um-form-input no-icon"
                    style={{ height: 75, padding: '8px 12px', resize: 'vertical' }}
                    placeholder="Additional terms, instructions, or internal remarks for this quotation..."
                    value={form.notes || ''}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  />
                </div>
              </div>

              {/* Modal Footer */}
              <div className="um-modal-footer">
                {isEditOpen && (
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ marginRight: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                    onClick={() => handleDownloadPdf(activeQuotation)}
                    disabled={downloadingId === activeQuotation.id}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="7 10 12 15 17 10" />
                      <line x1="12" y1="15" x2="12" y2="3" />
                    </svg>
                    <span>Download PDF</span>
                  </button>
                )}

                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => (isCreateOpen ? setIsCreateOpen(false) : setIsEditOpen(false))}
                  disabled={submitting}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="btn-primary"
                  disabled={submitting}
                  id="save-quotation-submit-btn"
                >
                  {submitting ? (
                    <>
                      <div className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} />
                      <span>Saving Quotation...</span>
                    </>
                  ) : (
                    <span>{isEditOpen ? 'Update Quotation' : 'Save Quotation'}</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================== */}
      {/* MODAL: DELETE QUOTATION CONFIRMATION       */}
      {/* ========================================== */}
      {isDeleteOpen && activeQuotation && (
        <div
          className="um-modal-backdrop"
          onClick={() => !submitting && setIsDeleteOpen(false)}
        >
          <div
            className="um-modal-dialog modal-danger"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-quotation-modal-title"
          >
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon icon-danger">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="3 6 5 6 21 6" />
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                    <line x1="10" y1="11" x2="10" y2="17" />
                    <line x1="14" y1="11" x2="14" y2="17" />
                  </svg>
                </div>
                <div>
                  <h3 id="delete-quotation-modal-title" className="um-modal-title">Delete Quotation</h3>
                  <p className="um-modal-subtitle">Permanent deletion confirmation</p>
                </div>
              </div>

              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => !submitting && setIsDeleteOpen(false)}
                aria-label="Close dialog"
                disabled={submitting}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <div className="um-modal-body">
              <p style={{ fontSize: '0.92rem', color: 'var(--slate-700)', lineHeight: 1.5, marginBottom: 12 }}>
                Are you sure you want to delete <strong>Quotation {activeQuotation.id}</strong> for customer <strong>&quot;{activeQuotation.customer_name}&quot;</strong>?
              </p>
              <p style={{ fontSize: '0.84rem', color: 'var(--rose-600)', background: 'var(--rose-50)', padding: '10px 14px', borderRadius: 8, border: '1px solid var(--rose-200)' }}>
                <strong>Warning:</strong> All associated quotation material items will also be permanently deleted. This action cannot be reversed.
              </p>
            </div>

            <div className="um-modal-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setIsDeleteOpen(false)}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-danger-outline"
                style={{ background: 'var(--rose-600)', color: '#ffffff', borderColor: 'var(--rose-600)' }}
                onClick={handleDeleteConfirm}
                disabled={submitting}
                id="confirm-delete-quotation-btn"
              >
                {submitting ? (
                  <>
                    <div className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <span>Delete Quotation</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================== */}
      {/* MODAL: VIEW QUOTATION DETAILS (READ-ONLY)  */}
      {/* ========================================== */}
      {isViewOpen && activeQuotation && (
        <div
          className="um-modal-backdrop"
          onClick={() => setIsViewOpen(false)}
        >
          <div
            className="um-modal-dialog modal-challan"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="view-quotation-modal-title"
          >
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon" style={{ background: '#f0f9ff', color: '#0369a1' }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                </div>
                <div>
                  <h3 id="view-quotation-modal-title" className="um-modal-title">
                    Quotation {activeQuotation.id}
                  </h3>
                  <p className="um-modal-subtitle">
                    Complete quotation breakdown, material items, charges, and GST details
                  </p>
                </div>
              </div>

              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => setIsViewOpen(false)}
                aria-label="Close dialog"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <div className="um-modal-body" style={{ maxHeight: 'calc(88vh - 120px)', overflowY: 'auto' }}>
              {viewLoading ? (
                <div className="um-loading-state" style={{ minHeight: 180 }}>
                  <div className="spinner spinner-primary" style={{ width: 28, height: 28 }} />
                  <span>Loading full quotation details...</span>
                </div>
              ) : (
                (() => {
                  const qItems = Array.isArray(activeQuotation.items) ? activeQuotation.items : [];
                  const matTotal = qItems.reduce((sum, it) => sum + (parseFloat(it.amount) || 0), 0);
                  const loadingCharge = parseFloat(activeQuotation.loading_or_unloading_charge_at_godown) || 0;
                  const transportCharge = parseFloat(activeQuotation.transport_taken_or_return) || 0;
                  const depositAmount =
                    parseFloat(activeQuotation.total_deposit_amount ?? activeQuotation.total_deposite_amount) || 0;
                  const taxableAmount =
                    activeQuotation.taxable_amount !== undefined && activeQuotation.taxable_amount !== null
                      ? Number(activeQuotation.taxable_amount) || 0
                      : calculateTaxableAmount(activeQuotation);

                  const joinedSiteAddr = formatFullAddress({
                    site_address1: activeQuotation.site_address1,
                    site_address_line2: activeQuotation.site_address_line2,
                    place: activeQuotation.site_place,
                    state: activeQuotation.site_state,
                    pincode: activeQuotation.site_pincode,
                  });
                  const siteDisplay = activeQuotation.site_address || joinedSiteAddr || '—';

                  const gstRateLabel =
                    activeQuotation.site_gst_rate !== null &&
                      activeQuotation.site_gst_rate !== undefined &&
                      activeQuotation.site_gst_rate !== ''
                      ? `${activeQuotation.site_gst_rate}%`
                      : '';
                  let gstDisplay = 'Exempt / Not Applicable';
                  if (activeQuotation.site_sgst_cgst) {
                    gstDisplay = `SGST + CGST${gstRateLabel ? ` (${gstRateLabel})` : ''}`;
                  } else if (activeQuotation.site_igst) {
                    gstDisplay = `IGST${gstRateLabel ? ` (${gstRateLabel})` : ''}${activeQuotation.site_sez ? ' • SEZ' : ''}`;
                  }
                  const gstin = activeQuotation.site_ship_to_gstin || activeQuotation.party_gst_number || '';

                  return (
                    <>
                      {/* Summary Grid */}
                      <div className="challan-view-grid">
                        <div className="challan-view-item">
                          <span className="challan-view-label">Quotation Number</span>
                          <span className="challan-view-val" style={{ color: '#0369a1' }}>
                            {activeQuotation.id}
                          </span>
                        </div>

                        <div className="challan-view-item">
                          <span className="challan-view-label">Quotation Date</span>
                          <span className="challan-view-val">
                            {formatDateTime(activeQuotation.date)}
                          </span>
                        </div>

                        <div className="challan-view-item">
                          <span className="challan-view-label">Party Name</span>
                          <span className="challan-view-val" style={{ fontWeight: 700 }}>
                            {activeQuotation.party_name_joined || activeQuotation.customer_name || '—'}
                          </span>
                        </div>

                        <div className="challan-view-item">
                          <span className="challan-view-label">Mobile Number</span>
                          <span className="challan-view-val">
                            {activeQuotation.mobile_number || activeQuotation.party_mobile || '—'}
                          </span>
                        </div>

                        <div className="challan-view-item">
                          <span className="challan-view-label">Project Name</span>
                          <span className="challan-view-val">
                            {activeQuotation.project_name || '—'}
                          </span>
                        </div>

                        <div className="challan-view-item">
                          <span className="challan-view-label">Site Name</span>
                          <span className="challan-view-val">
                            {siteDisplay}
                          </span>
                        </div>

                        {(activeQuotation.from_date || activeQuotation.to_date) && (
                          <div className="challan-view-item">
                            <span className="challan-view-label">Period (From – To)</span>
                            <span className="challan-view-val">
                              {activeQuotation.from_date || '—'} to {activeQuotation.to_date || '—'}
                            </span>
                          </div>
                        )}

                        <div className="challan-view-item">
                          <span className="challan-view-label">GST Details</span>
                          <span className="challan-view-val">
                            {gstDisplay}
                            {gstin ? (
                              <span style={{ display: 'block', fontSize: '0.78rem', color: '#475569', fontFamily: 'monospace' }}>
                                GSTIN: {gstin}
                              </span>
                            ) : null}
                          </span>
                        </div>
                      </div>

                      {activeQuotation.customer_address && (
                        <div style={{ background: '#f8fafc', padding: '10px 14px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: '0.85rem' }}>
                          <span style={{ fontWeight: 600, color: '#475569', display: 'block', marginBottom: 2 }}>Customer Address:</span>
                          <span style={{ color: '#1e293b' }}>{activeQuotation.customer_address}</span>
                        </div>
                      )}

                      {activeQuotation.notes && (
                        <div style={{ background: '#f8fafc', padding: '10px 14px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: '0.85rem' }}>
                          <span style={{ fontWeight: 600, color: '#475569', display: 'block', marginBottom: 2 }}>Notes:</span>
                          <span style={{ color: '#1e293b' }}>{activeQuotation.notes}</span>
                        </div>
                      )}

                      {/* Material Items Table */}
                      <div className="quotation-items-container" style={{ margin: '8px 0' }}>
                        <div className="quotation-items-header">
                          <div className="quotation-items-title">
                            <span>Quotation Material Items ({qItems.length})</span>
                          </div>
                        </div>

                        <div className="quotation-items-table-wrap">
                          {qItems.length > 0 ? (
                            <table className="quotation-items-table">
                              <thead>
                                <tr>
                                  <th style={{ width: 40, textAlign: 'center' }}>#</th>
                                  <th>Material Name</th>
                                  <th style={{ width: 90, textAlign: 'center' }}>Qty</th>
                                  <th style={{ width: 110, textAlign: 'right' }}>Rate</th>
                                  <th style={{ width: 80, textAlign: 'center' }}>Days</th>
                                  <th style={{ width: 130, textAlign: 'right' }}>Amount</th>
                                  <th>Remarks</th>
                                </tr>
                              </thead>
                              <tbody>
                                {qItems.map((it, idx) => (
                                  <tr key={it.id || idx}>
                                    <td style={{ textAlign: 'center', color: '#64748b' }}>{idx + 1}</td>
                                    <td style={{ fontWeight: 600 }}>{it.material_name || `Material #${it.material_id}`}</td>
                                    <td style={{ textAlign: 'center', fontWeight: 700 }}>{Number(it.qty) || 0}</td>
                                    <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{formatCurrency(it.rate || 0)}</td>
                                    <td style={{ textAlign: 'center', color: '#475569' }}>{Number(it.days) || 0}</td>
                                    <td style={{ textAlign: 'right', fontWeight: 700, fontFamily: 'monospace', color: '#0f172a' }}>
                                      {formatCurrency(it.amount || 0)}
                                    </td>
                                    <td style={{ color: '#64748b', fontSize: '0.85rem' }}>{it.remarks || '—'}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          ) : (
                            <div style={{ padding: '24px 16px', textAlign: 'center', color: '#64748b', fontSize: '0.88rem' }}>
                              No material items recorded for this quotation.
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Charges & Totals Summary Footer */}
                      <div style={{ background: '#f8fafc', padding: '16px', borderRadius: 10, border: '1px solid #e2e8f0', marginTop: 6 }}>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 14 }}>
                          <div>
                            <div style={{ fontSize: '0.78rem', color: '#64748b' }}>Material Items Total</div>
                            <div style={{ fontSize: '1.05rem', fontWeight: 700, color: '#1e293b', fontFamily: 'monospace' }}>
                              {formatCurrency(matTotal)}
                            </div>
                          </div>

                          <div>
                            <div style={{ fontSize: '0.78rem', color: '#64748b' }}>Loading / Unloading (Godown)</div>
                            <div style={{ fontSize: '1.05rem', fontWeight: 700, color: '#1e293b', fontFamily: 'monospace' }}>
                              {formatCurrency(loadingCharge)}
                            </div>
                          </div>

                          <div>
                            <div style={{ fontSize: '0.78rem', color: '#64748b' }}>Transport Taken / Return</div>
                            <div style={{ fontSize: '1.05rem', fontWeight: 700, color: '#1e293b', fontFamily: 'monospace' }}>
                              {formatCurrency(transportCharge)}
                            </div>
                          </div>

                          <div>
                            <div style={{ fontSize: '0.78rem', color: '#0369a1', fontWeight: 600 }}>Taxable Amount</div>
                            <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#0369a1', fontFamily: 'monospace' }}>
                              {formatCurrency(taxableAmount)}
                            </div>
                          </div>

                          <div>
                            <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>Deposit Amount</div>
                            <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#1e293b', fontFamily: 'monospace' }}>
                              {formatCurrency(depositAmount)}
                            </div>
                          </div>

                          <div>
                            <div style={{ fontSize: '0.78rem', color: '#059669', fontWeight: 600 }}>Total Amount</div>
                            <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#059669', fontFamily: 'monospace' }}>
                              {formatCurrency(depositAmount)}
                            </div>
                          </div>
                        </div>
                      </div>
                    </>
                  );
                })()
              )}
            </div>

            <div className="um-modal-footer">
              <button
                type="button"
                className="btn-primary"
                onClick={() => setIsViewOpen(false)}
                id="close-view-quotation-btn"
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

