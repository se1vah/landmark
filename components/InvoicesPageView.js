'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import TableMaterialCombobox from '@/components/TableMaterialCombobox';
import ToastNotification from '@/components/ToastNotification';
import TaxInvoicePreview from '@/components/TaxInvoicePreview';
import {
  calculateInvoiceTotals,
  diffDays,
  formatDisplayDate,
  formatInvoiceNo,
  getTodayYmd,
  toYmdDate,
} from '@/lib/invoices';
import { formatFullAddress } from '@/lib/address';
import { usePermissions } from '@/components/PermissionContext';
import TablePaginationBar from '@/components/TablePaginationBar';

const getBillingPeriodDays = (fromDate, toDate) => {
  const fromYmd = toYmdDate(fromDate);
  const toYmd = toYmdDate(toDate);
  if (!fromYmd || !toYmd || toYmd < fromYmd) return null;
  return diffDays(fromYmd, toYmd) + 1;
};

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

export default function InvoicesPageView() {
  const { canCreate, canEdit, canDelete } = usePermissions();
  // ==========================================
  // STATE: INVOICES LIST & COMPANY
  // ==========================================
  const [invoices, setInvoices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [companyInfo, setCompanyInfo] = useState(null);

  // ==========================================
  // STATE: PARTIES, SITES, MATERIALS
  // ==========================================
  const [parties, setParties] = useState([]);
  const [partiesLoading, setPartiesLoading] = useState(false);
  const [partySearch, setPartySearch] = useState('');
  const [partyDropdownOpen, setPartyDropdownOpen] = useState(false);
  const [partyHighlightIdx, setPartyHighlightIdx] = useState(-1);
  const partyBoxRef = useRef(null);

  const [sites, setSites] = useState([]);
  const [sitesLoading, setSitesLoading] = useState(false);
  const [siteSearch, setSiteSearch] = useState('');
  const [siteDropdownOpen, setSiteDropdownOpen] = useState(false);
  const [siteHighlightIdx, setSiteHighlightIdx] = useState(-1);
  const siteBoxRef = useRef(null);

  const [materials, setMaterials] = useState([]);
  const [materialsLoading, setMaterialsLoading] = useState(false);

  // ==========================================
  // STATE: MODALS & FORM
  // ==========================================
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isViewOpen, setIsViewOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);

  const [activeInvoice, setActiveInvoice] = useState(null);
  const [activeCompany, setActiveCompany] = useState(null);
  const [viewLoading, setViewLoading] = useState(false);
  const [editLoading, setEditLoading] = useState(false);
  const [calculating, setCalculating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [downloadingId, setDownloadingId] = useState(null);

  const [calcMeta, setCalcMeta] = useState(null); // { taken_lots_count, return_entries_count }
  const [fromDateTouched, setFromDateTouched] = useState(false);

  const [form, setForm] = useState({
    id: null,
    invoice_date: getTodayYmd(),
    from_date: '',
    to_date: getTodayYmd(),
    party_id: '',
    site_id: '',
    gst_value: '0',
  });
  const [items, setItems] = useState([]);
  const [formErrors, setFormErrors] = useState({});

  // ==========================================
  // TOAST NOTIFICATIONS
  // ==========================================
  const [notification, setNotification] = useState(null);
  const showToast = useCallback((message, type = 'success') => {
    setNotification({ type, message });
    setTimeout(() => {
      setNotification((curr) => (curr?.message === message ? null : curr));
    }, 4500);
  }, []);

  // ==========================================
  // DATA FETCHING
  // ==========================================
  const fetchInvoices = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/invoices');
      const data = await res.json();
      if (data.success && Array.isArray(data.invoices)) {
        setInvoices(data.invoices);
      } else {
        showToast(data.message || 'Failed to load invoices.', 'error');
      }
    } catch (err) {
      console.error('Error loading invoices:', err);
      showToast('Network error while loading invoices.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  const fetchParties = useCallback(async () => {
    try {
      setPartiesLoading(true);
      const res = await fetch('/api/parties');
      const data = await res.json();
      if (data.success && Array.isArray(data.parties)) {
        setParties(data.parties);
      }
    } catch (err) {
      console.error('Error loading parties:', err);
    } finally {
      setPartiesLoading(false);
    }
  }, []);

  const fetchMaterials = useCallback(async () => {
    try {
      setMaterialsLoading(true);
      const res = await fetch('/api/materials');
      const data = await res.json();
      if (data.success && Array.isArray(data.materials)) {
        setMaterials(data.materials);
      }
    } catch (err) {
      console.error('Error loading materials:', err);
    } finally {
      setMaterialsLoading(false);
    }
  }, []);

  const fetchCompany = useCallback(async () => {
    try {
      const res = await fetch('/api/company');
      const data = await res.json();
      if (data.success && data.company) {
        setCompanyInfo(data.company);
      }
    } catch (err) {
      console.error('Error loading company info:', err);
    }
  }, []);

  const fetchSitesForParty = useCallback(async (partyId) => {
    if (!partyId) {
      setSites([]);
      return [];
    }
    try {
      setSitesLoading(true);
      const res = await fetch(`/api/sites?party_id=${encodeURIComponent(partyId)}`);
      const data = await res.json();
      if (data.success && Array.isArray(data.sites)) {
        setSites(data.sites);
        return data.sites;
      }
      setSites([]);
      return [];
    } catch (err) {
      console.error('Error loading sites:', err);
      setSites([]);
      return [];
    } finally {
      setSitesLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchInvoices();
    fetchParties();
    fetchMaterials();
    fetchCompany();
  }, [fetchInvoices, fetchParties, fetchMaterials, fetchCompany]);

  // Close dropdowns when clicking outside
  useEffect(() => {
    const handleOutside = (e) => {
      if (partyBoxRef.current && !partyBoxRef.current.contains(e.target)) {
        setPartyDropdownOpen(false);
      }
      if (siteBoxRef.current && !siteBoxRef.current.contains(e.target)) {
        setSiteDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Materials lookup map synced with existing /api/materials master data
  const materialsMap = useMemo(() => {
    const map = new Map();
    materials.forEach((m) => map.set(Number(m.id), m));
    return map;
  }, [materials]);

  // Selected Site object
  const selectedSite = useMemo(() => {
    if (!form.site_id) return null;
    return sites.find((s) => String(s.id) === String(form.site_id)) || null;
  }, [sites, form.site_id]);

  // ==========================================
  // CHALLAN & RETURN AUTO-CALCULATION
  // ==========================================
  const runRentalCalculation = useCallback(
    async ({ siteId, fromDate, toDate, syncFromDate = false }) => {
      if (!siteId) {
        setItems([]);
        setCalcMeta(null);
        return;
      }
      try {
        setCalculating(true);
        const params = new URLSearchParams({ site_id: String(siteId) });
        if (fromDate) params.set('from_date', fromDate);
        if (toDate) params.set('to_date', toDate);

        const res = await fetch(`/api/invoices/calculate?${params.toString()}`);
        const data = await res.json();

        if (!data.success) {
          showToast(data.message || 'Failed to calculate items from challans.', 'error');
          return;
        }

        if (syncFromDate && data.from_date) {
          setForm((prev) => ({
            ...prev,
            from_date: data.from_date,
            to_date: data.to_date || prev.to_date,
          }));
        }

        const calculatedRows = (data.items || []).map((it, idx) => {
          const masterMat = materialsMap.get(Number(it.material));
          const matRate =
            masterMat && masterMat.per_day_rate !== undefined && masterMat.per_day_rate !== null
              ? parseFloat(masterMat.per_day_rate) || 0
              : parseFloat(it.rate) || 0;
          const qty = parseInt(it.qty, 10) || 0;
          const days = parseInt(it.days, 10) || 0;
          const amount = Number((qty * days * matRate).toFixed(2));
          return {
            rowKey: `calc-${it.material}-${it.from_date}-${it.to_date}-${idx}-${Date.now()}`,
            material: String(it.material),
            material_name: masterMat?.material_name || it.material_name || '',
            from_date: it.from_date,
            to_date: it.to_date,
            days: String(days),
            qty: String(qty),
            rate: matRate.toFixed(2),
            amount: amount.toFixed(2),
          };
        });

        setItems(calculatedRows);
        setCalcMeta({
          taken_lots_count: data.taken_lots_count || 0,
          return_entries_count: data.return_entries_count || 0,
        });
        setFormErrors((prev) => ({ ...prev, items: undefined }));
      } catch (err) {
        console.error('Error calculating rental items:', err);
        showToast('Network error while calculating rental items.', 'error');
      } finally {
        setCalculating(false);
      }
    },
    [materialsMap, showToast]
  );

  // ==========================================
  // SEARCHABLE PARTY & SITE FILTERING
  // ==========================================
  const filteredParties = useMemo(() => {
    const q = partySearch.trim().toLowerCase();
    if (!q) return parties;
    return parties.filter(
      (p) =>
        (p.party_name || '').toLowerCase().includes(q) ||
        (p.place || '').toLowerCase().includes(q) ||
        (p.mobile || '').toLowerCase().includes(q)
    );
  }, [parties, partySearch]);

  const formatSiteLabel = (site) => {
    if (!site) return '';
    return [site.site_address1, site.place, site.state].filter(Boolean).join(', ');
  };

  const filteredSites = useMemo(() => {
    const q = siteSearch.trim().toLowerCase();
    if (!q) return sites;
    return sites.filter((s) => formatSiteLabel(s).toLowerCase().includes(q));
  }, [sites, siteSearch]);

  const handleSelectSite = useCallback(
    async (siteObj, overrideFromDate, overrideToDate) => {
      if (!siteObj) {
        setForm((prev) => ({ ...prev, site_id: '' }));
        setSiteSearch('');
        setItems([]);
        setCalcMeta(null);
        return;
      }

      const defaultGst =
        siteObj.gst_rate !== null && siteObj.gst_rate !== undefined && siteObj.gst_rate !== ''
          ? String(siteObj.gst_rate)
          : companyInfo?.gst_value !== null && companyInfo?.gst_value !== undefined
          ? String(companyInfo.gst_value)
          : '0';

      const targetToDate = overrideToDate || form.to_date || getTodayYmd();
      const targetFromDate = fromDateTouched ? (overrideFromDate || form.from_date) : '';

      setForm((prev) => ({
        ...prev,
        site_id: String(siteObj.id),
        gst_value: defaultGst,
      }));
      setSiteSearch(formatSiteLabel(siteObj));
      setSiteDropdownOpen(false);
      setFormErrors((prev) => ({ ...prev, site_id: undefined }));

      await runRentalCalculation({
        siteId: siteObj.id,
        fromDate: targetFromDate,
        toDate: targetToDate,
        syncFromDate: !fromDateTouched,
      });
    },
    [companyInfo, form.from_date, form.to_date, fromDateTouched, runRentalCalculation]
  );

  const handleSelectParty = useCallback(
    async (partyObj) => {
      if (!partyObj) {
        setForm((prev) => ({ ...prev, party_id: '', site_id: '' }));
        setPartySearch('');
        setSiteSearch('');
        setSites([]);
        setItems([]);
        setCalcMeta(null);
        return;
      }

      setForm((prev) => ({
        ...prev,
        party_id: String(partyObj.id),
        site_id: '',
      }));
      setPartySearch(partyObj.party_name || '');
      setPartyDropdownOpen(false);
      setSiteSearch('');
      setItems([]);
      setCalcMeta(null);
      setFormErrors((prev) => ({ ...prev, party_id: undefined, site_id: undefined }));

      const partySites = await fetchSitesForParty(partyObj.id);
      if (partySites.length === 1) {
        await handleSelectSite(partySites[0]);
      }
    },
    [fetchSitesForParty, handleSelectSite]
  );

  // ==========================================
  // LIVE ITEM & INVOICE TOTAL CALCULATIONS
  // ==========================================
  const duplicateKeysSet = useMemo(() => {
    const counts = new Map();
    items.forEach((it) => {
      if (!it.material || !it.from_date || !it.to_date) return;
      const k = `${it.material}|${it.from_date}|${it.to_date}`;
      counts.set(k, (counts.get(k) || 0) + 1);
    });
    const dups = new Set();
    counts.forEach((cnt, key) => {
      if (cnt > 1) dups.add(key);
    });
    return dups;
  }, [items]);

  const totals = useMemo(() => {
    return calculateInvoiceTotals(items, form.gst_value);
  }, [items, form.gst_value]);

  const updateItemRow = (idx, updates) => {
    setItems((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, ...updates };

        // Auto-recalculate days if from_date or to_date changed
        if (updates.from_date !== undefined || updates.to_date !== undefined) {
          if (next.from_date && next.to_date) {
            next.days = String(diffDays(next.from_date, next.to_date));
          }
        }

        const q = parseInt(next.qty, 10) || 0;
        const d = parseInt(next.days, 10) || 0;
        const r = parseFloat(next.rate) || 0;
        next.amount = (q * d * r).toFixed(2);
        return next;
      })
    );
    setFormErrors((prev) => ({ ...prev, items: undefined }));
  };

  const handleMaterialChange = (idx, matId) => {
    if (!matId) {
      updateItemRow(idx, { material: '', material_name: '', rate: '0.00' });
      return;
    }
    const mat = materialsMap.get(Number(matId));
    const rateVal =
      mat && mat.per_day_rate !== undefined && mat.per_day_rate !== null
        ? Number(mat.per_day_rate).toFixed(2)
        : '0.00';
    updateItemRow(idx, {
      material: String(matId),
      material_name: mat?.material_name || '',
      rate: rateVal,
    });
  };

  const handleAddEmptyRow = () => {
    const fDate = form.from_date || getTodayYmd();
    const tDate = form.to_date || getTodayYmd();
    const d = diffDays(fDate, tDate);
    setItems((prev) => [
      ...prev,
      {
        rowKey: `manual-${Date.now()}-${Math.random()}`,
        material: '',
        material_name: '',
        from_date: fDate,
        to_date: tDate,
        days: String(d),
        qty: '1',
        rate: '0.00',
        amount: '0.00',
      },
    ]);
  };

  const handleRemoveRow = (idx) => {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  // ==========================================
  // MODAL OPENERS: CREATE, EDIT, VIEW, DELETE
  // ==========================================
  const handleOpenCreate = () => {
    if (!canCreate) return;
    const today = getTodayYmd();
    setForm({
      id: null,
      invoice_date: today,
      from_date: '',
      to_date: today,
      party_id: '',
      site_id: '',
      gst_value: companyInfo?.gst_value ? String(companyInfo.gst_value) : '0',
    });
    setPartySearch('');
    setSiteSearch('');
    setSites([]);
    setItems([]);
    setCalcMeta(null);
    setFromDateTouched(false);
    setFormErrors({});
    setIsEditOpen(false);
    setIsCreateOpen(true);
  };

  const handleOpenEdit = async (inv) => {
    if (!canEdit) return;
    try {
      setEditLoading(true);
      setFormErrors({});
      setCalcMeta(null);
      setFromDateTouched(true);
      setIsCreateOpen(false);
      setIsEditOpen(true);

      const res = await fetch(`/api/invoices/${inv.id}`);
      const data = await res.json();
      if (!data.success || !data.invoice) {
        showToast(data.message || 'Failed to load invoice details.', 'error');
        setIsEditOpen(false);
        return;
      }

      const full = data.invoice;
      setForm({
        id: full.id,
        invoice_date: full.invoice_date || getTodayYmd(),
        from_date: full.from_date || '',
        to_date: full.to_date || getTodayYmd(),
        party_id: String(full.party_id),
        site_id: String(full.site_id),
        gst_value: String(full.gst_value ?? 0),
      });
      setPartySearch(full.party_name || '');

      const partySites = await fetchSitesForParty(full.party_id);
      const matchedSite = partySites.find((s) => String(s.id) === String(full.site_id));
      setSiteSearch(
        matchedSite
          ? formatSiteLabel(matchedSite)
          : [full.site_address1, full.site_place, full.site_state].filter(Boolean).join(', ')
      );

      setItems(
        (full.items || []).map((it, idx) => ({
          rowKey: `edit-${it.id || idx}`,
          material: String(it.material),
          material_name: it.material_name || '',
          from_date: it.from_date,
          to_date: it.to_date,
          days: String(it.days ?? 0),
          qty: String(it.qty ?? 0),
          rate: Number(it.rate || 0).toFixed(2),
          amount: Number(it.amount || 0).toFixed(2),
        }))
      );
    } catch (err) {
      console.error('Error opening edit modal:', err);
      showToast('Failed to load invoice for editing.', 'error');
      setIsEditOpen(false);
    } finally {
      setEditLoading(false);
    }
  };

  const handleOpenView = async (inv) => {
    try {
      setIsViewOpen(true);
      setViewLoading(true);
      setActiveInvoice(inv);
      const res = await fetch(`/api/invoices/${inv.id}`);
      const data = await res.json();
      if (data.success && data.invoice) {
        setActiveInvoice(data.invoice);
        setActiveCompany(data.company || companyInfo);
      } else {
        showToast(data.message || 'Failed to load invoice preview.', 'error');
      }
    } catch (err) {
      console.error('Error loading invoice view:', err);
      showToast('Network error while loading invoice preview.', 'error');
    } finally {
      setViewLoading(false);
    }
  };

  const handleOpenDelete = (inv) => {
    if (!canDelete) return;
    setActiveInvoice(inv);
    setIsDeleteOpen(true);
  };

  // ==========================================
  // FORM SUBMISSION (CREATE / EDIT / DELETE / PDF)
  // ==========================================
  const validateFormBeforeSubmit = () => {
    const errors = {};
    if (!form.invoice_date) errors.invoice_date = 'Invoice Date is required.';
    if (!form.from_date) errors.from_date = 'From Date is required.';
    if (!form.to_date) errors.to_date = 'To Date is required.';
    if (form.from_date && form.to_date && form.to_date < form.from_date) {
      errors.to_date = 'To Date cannot be earlier than From Date.';
    }
    if (!form.party_id) errors.party_id = 'Please select a Party.';
    if (!form.site_id) errors.site_id = 'Please select a Site.';

    const gstNum = parseFloat(form.gst_value === '' ? '0' : form.gst_value);
    if (isNaN(gstNum) || gstNum < 0 || gstNum > 100) {
      errors.gst_value = 'GST Percentage must be between 0 and 100.';
    }

    if (!items || items.length === 0) {
      errors.items = 'At least one invoice material row is required.';
    } else if (duplicateKeysSet.size > 0) {
      errors.items = 'Duplicate material entries for the same From/To date range exist. Please merge or remove duplicates.';
    } else {
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (!it.material) {
          errors.items = `Row #${i + 1}: Please select a material.`;
          break;
        }
        if (!it.from_date || !it.to_date || it.to_date < it.from_date) {
          errors.items = `Row #${i + 1} (${it.material_name || 'Material'}): Valid From Date and To Date are required.`;
          break;
        }
        const q = parseInt(it.qty, 10);
        if (isNaN(q) || q <= 0) {
          errors.items = `Row #${i + 1} (${it.material_name || 'Material'}): Qty must be greater than 0.`;
          break;
        }
        const r = parseFloat(it.rate);
        if (isNaN(r) || r < 0) {
          errors.items = `Row #${i + 1} (${it.material_name || 'Material'}): Rate cannot be negative.`;
          break;
        }
      }
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSaveSubmit = async (e) => {
    e.preventDefault();
    if (!validateFormBeforeSubmit()) return;

    const payload = {
      invoice_date: form.invoice_date,
      from_date: form.from_date,
      to_date: form.to_date,
      party_id: Number(form.party_id),
      site_id: Number(form.site_id),
      gst_value: parseFloat(form.gst_value || '0') || 0,
      taxable_amount: totals.taxable_amount,
      total_gst_value: totals.total_gst_value,
      invoice_total: totals.invoice_total,
      items: items.map((it) => ({
        material: Number(it.material),
        from_date: it.from_date,
        to_date: it.to_date,
        days: parseInt(it.days, 10) || 0,
        qty: parseInt(it.qty, 10) || 0,
        rate: parseFloat(it.rate) || 0,
        amount: parseFloat(it.amount) || 0,
      })),
    };

    try {
      setSubmitting(true);
      const isEditing = isEditOpen && form.id;
      const url = isEditing ? `/api/invoices/${form.id}` : '/api/invoices';
      const method = isEditing ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (!data.success) {
        showToast(data.message || 'Failed to save invoice.', 'error');
        return;
      }

      showToast(data.message || 'Invoice saved successfully.', 'success');
      setIsCreateOpen(false);
      setIsEditOpen(false);
      await fetchInvoices();
    } catch (err) {
      console.error('Error saving invoice:', err);
      showToast('Network error while saving invoice.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!activeInvoice) return;
    try {
      setSubmitting(true);
      const res = await fetch(`/api/invoices/${activeInvoice.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!data.success) {
        showToast(data.message || 'Failed to delete invoice.', 'error');
        return;
      }
      showToast(data.message || 'Invoice deleted successfully.', 'success');
      setIsDeleteOpen(false);
      setActiveInvoice(null);
      await fetchInvoices();
    } catch (err) {
      console.error('Error deleting invoice:', err);
      showToast('Network error while deleting invoice.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadPdf = async (inv) => {
    try {
      setDownloadingId(inv.id);
      const res = await fetch(`/api/invoices/${inv.id}/pdf`);
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        showToast(errData.message || 'Failed to generate PDF.', 'error');
        return;
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Invoice_${inv.invoice_no || formatInvoiceNo(inv.id)}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Error downloading PDF:', err);
      showToast('Failed to download invoice PDF.', 'error');
    } finally {
      setDownloadingId(null);
    }
  };

  // ==========================================
  // FILTERED INVOICES LIST
  // ==========================================
  const filteredInvoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return invoices;
    return invoices.filter((inv) => {
      const no = (inv.invoice_no || formatInvoiceNo(inv.id)).toLowerCase();
      const party = (inv.party_name || '').toLowerCase();
      const site = (inv.site_display || '').toLowerCase();
      return no.includes(q) || String(inv.id).includes(q) || party.includes(q) || site.includes(q);
    });
  }, [invoices, search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredInvoices.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedInvoices = useMemo(() => {
    const start = (safeCurrentPage - 1) * pageSize;
    return filteredInvoices.slice(start, start + pageSize);
  }, [filteredInvoices, safeCurrentPage, pageSize]);

  return (
    <div className="ps-management-container">
      {/* Toast Notification */}
      <ToastNotification notification={notification} onClose={() => setNotification(null)} />

      {/* ========================================== */}
      {/* INVOICES LISTING SECTION                   */}
      {/* ========================================== */}
      <section className="ps-table-section no-print">
        <div className="ps-section-top-block" style={{ gap: 10 }}>
          <div className="saas-page-header">
            <div className="saas-page-header-left">
              <div className="ps-title-row">
                <div className="ps-icon-badge" style={{ background: '#eff6ff', color: '#1d63eb' }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1z" />
                    <line x1="8" y1="8" x2="16" y2="8" />
                    <line x1="8" y1="12" x2="16" y2="12" />
                    <line x1="8" y1="16" x2="12" y2="16" />
                  </svg>
                </div>
                <h2 className="ps-section-title">
                  <span>Invoices</span>
                  <span className="saas-count-pill">{invoices.length}</span>
                </h2>
              </div>

              <p className="ps-instruction-text">
                Generate rental tax invoices automatically from site-wise Taken &amp; Return challans, customize billing rates &amp; GST, and export A4 PDFs.
              </p>
            </div>

            {canCreate && (
              <button
                type="button"
                className="btn-primary ps-action-btn"
                onClick={handleOpenCreate}
                id="create-invoice-btn"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                <span>Create Invoice</span>
              </button>
            )}
          </div>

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
                placeholder="Search Invoices (Invoice No, Party Name, Site)..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search Invoices"
                id="invoices-search-input"
              />
              {search && (
                <button
                  type="button"
                  className="um-search-clear-btn"
                  onClick={() => setSearch('')}
                  title="Clear search"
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

        {/* Table Card */}
        <div className="ps-fixed-table-card">
          {loading ? (
            <div className="um-loading-state">
              <div className="spinner spinner-primary" style={{ width: 28, height: 28 }} />
              <span>Loading invoices...</span>
            </div>
          ) : filteredInvoices.length === 0 ? (
            <div className="um-empty-state">
              <div className="um-empty-icon-wrap">
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1z" />
                  <line x1="8" y1="8" x2="16" y2="8" />
                  <line x1="8" y1="12" x2="16" y2="12" />
                </svg>
              </div>
              <h3 className="um-empty-title">
                {search ? 'No invoices match your search' : 'No invoices created yet'}
              </h3>
              <p className="um-empty-desc">
                {search
                  ? `No invoice records found matching "${search}".`
                  : 'Create your first tax invoice by clicking "Create Invoice" above. Rental days and quantities will be calculated automatically from site challans.'}
              </p>
              {!search && canCreate && (
                <button type="button" className="btn-primary" onClick={handleOpenCreate}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                  <span>Create Your First Invoice</span>
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="saas-desktop-table-wrap">
                <div className="ps-table-scroll-container">
                  <table className="um-table" id="invoices-data-table">
                    <thead>
                      <tr>
                        <th style={{ width: 115 }}>Invoice No</th>
                        <th style={{ width: 120 }}>Invoice Date</th>
                        <th style={{ width: 200 }}>Billing Period</th>
                        <th>Party &amp; Site</th>
                        <th style={{ textAlign: 'right', width: 130 }}>Taxable</th>
                        <th style={{ textAlign: 'right', width: 130 }}>GST</th>
                        <th style={{ textAlign: 'right', width: 140 }}>Invoice Total</th>
                        <th style={{ textAlign: 'right', width: 165 }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedInvoices.map((inv) => (
                        <tr key={inv.id} className="ps-table-row">
                          <td>
                            <button
                              type="button"
                              onClick={() => handleOpenView(inv)}
                              className="quotation-number-badge"
                              style={{ cursor: 'pointer' }}
                              title="Click to view / print Tax Invoice"
                            >
                              {inv.invoice_no || formatInvoiceNo(inv.id)}
                            </button>
                          </td>
                          <td>
                            <span className="ps-info-text">{formatDisplayDate(inv.invoice_date)}</span>
                          </td>
                          <td>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                              <span className="ps-info-text" style={{ fontSize: '0.82rem', whiteSpace: 'nowrap' }}>
                                {formatDisplayDate(inv.from_date)} → {formatDisplayDate(inv.to_date)}
                              </span>
                              {(() => {
                                const totalDays = getBillingPeriodDays(inv.from_date, inv.to_date);
                                return totalDays !== null ? (
                                  <span
                                    className="ps-tag tag-unregistered"
                                    style={{ fontSize: '0.72rem', fontWeight: 600, fontFamily: 'monospace, var(--font-sans)' }}
                                  >
                                    [ {totalDays} Days ]
                                  </span>
                                ) : null;
                              })()}
                            </div>
                          </td>
                          <td>
                            <div className="ps-name-cell">
                              <span className="ps-party-name" style={{ fontWeight: 600 }}>
                                {inv.party_name}
                              </span>
                              <span
                                className="ps-tag tag-unregistered"
                                style={{
                                  alignSelf: 'flex-start',
                                  fontSize: '0.74rem',
                                  maxWidth: 320,
                                  whiteSpace: 'normal',
                                  textAlign: 'left',
                                  lineHeight: 1.35,
                                }}
                              >
                                {formatFullAddress(inv) || `Site #${inv.site_id}`} ({inv.items_count} item{inv.items_count === 1 ? '' : 's'})
                              </span>
                            </div>
                          </td>
                          <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 600 }}>
                            {formatCurrency(inv.taxable_amount)}
                          </td>
                          <td style={{ textAlign: 'right', fontSize: '0.84rem' }}>
                            <div style={{ fontWeight: 600, fontFamily: 'monospace' }}>
                              {formatCurrency(inv.total_gst_value)}
                            </div>
                            <div style={{ fontSize: '0.73rem', color: '#64748b' }}>
                              @{inv.gst_value}%
                            </div>
                          </td>
                          <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: '#0f172a' }}>
                            {formatCurrency(inv.invoice_total)}
                          </td>
                          <td>
                            <div className="um-actions-cell" style={{ justifyContent: 'flex-end' }}>
                              <button
                                type="button"
                                className="um-action-btn view-btn"
                                title="View / Print Tax Invoice"
                                onClick={() => handleOpenView(inv)}
                                aria-label={`View Invoice ${inv.invoice_no}`}
                              >
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                                  <circle cx="12" cy="12" r="3" />
                                </svg>
                              </button>

                              <button
                                type="button"
                                className="um-action-btn pdf-btn"
                                title="Download A4 PDF"
                                onClick={() => handleDownloadPdf(inv)}
                                disabled={downloadingId === inv.id}
                                aria-label={`Download PDF Invoice ${inv.invoice_no}`}
                              >
                                {downloadingId === inv.id ? (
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
                                  title="Edit Invoice"
                                  onClick={() => handleOpenEdit(inv)}
                                  aria-label={`Edit Invoice ${inv.invoice_no}`}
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
                                  title="Delete Invoice"
                                  onClick={() => handleOpenDelete(inv)}
                                  aria-label={`Delete Invoice ${inv.invoice_no}`}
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
                {paginatedInvoices.map((inv) => {
                  const totalDays = getBillingPeriodDays(inv.from_date, inv.to_date);
                  const invLabel = inv.invoice_no || formatInvoiceNo(inv.id);
                  const siteText = formatFullAddress(inv) || `Site #${inv.site_id}`;
                  return (
                    <div key={`mobile-invoice-${inv.id}`} className="saas-mobile-card">
                      <div className="saas-mobile-card-top">
                        <button
                          type="button"
                          onClick={() => handleOpenView(inv)}
                          className="saas-mobile-id-badge"
                          style={{ cursor: 'pointer' }}
                        >
                          # {invLabel}
                        </button>

                        <div className="saas-mobile-card-actions">
                          <button
                            type="button"
                            className="um-action-btn view-btn"
                            title="View / Print Tax Invoice"
                            onClick={() => handleOpenView(inv)}
                            aria-label={`View Invoice ${invLabel}`}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                              <circle cx="12" cy="12" r="3" />
                            </svg>
                          </button>
                          <button
                            type="button"
                            className="um-action-btn pdf-btn"
                            title="Download A4 PDF"
                            onClick={() => handleDownloadPdf(inv)}
                            disabled={downloadingId === inv.id}
                            aria-label={`Download PDF Invoice ${invLabel}`}
                          >
                            {downloadingId === inv.id ? (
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
                              title="Edit Invoice"
                              onClick={() => handleOpenEdit(inv)}
                              aria-label={`Edit Invoice ${invLabel}`}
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
                              title="Delete Invoice"
                              onClick={() => handleOpenDelete(inv)}
                              aria-label={`Delete Invoice ${invLabel}`}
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
                          <span style={{ fontWeight: 700, color: '#0f172a' }}>{inv.party_name}</span>
                          <span className="saas-inline-pill">
                            {inv.items_count} item{inv.items_count === 1 ? '' : 's'}
                          </span>
                        </div>

                        <div className="saas-mobile-card-line">
                          <svg className="saas-mobile-card-line-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                            <circle cx="12" cy="10" r="3" />
                          </svg>
                          <span>{siteText}</span>
                        </div>

                        <div className="saas-mobile-card-line" style={{ fontSize: '0.78rem', color: '#475569' }}>
                          <span>
                            {formatDisplayDate(inv.from_date)} → {formatDisplayDate(inv.to_date)}
                            {totalDays !== null ? ` [ ${totalDays} Days ]` : ''}
                          </span>
                        </div>

                        <div className="saas-mobile-card-footer">
                          <span style={{ fontSize: '0.76rem', color: '#64748b' }}>
                            {formatDisplayDate(inv.invoice_date)} · GST @{inv.gst_value}%
                          </span>
                          <span className="saas-mobile-amount">{formatCurrency(inv.invoice_total)}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <TablePaginationBar
                totalItems={filteredInvoices.length}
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
      {/* MODAL: CREATE / EDIT INVOICE               */}
      {/* ========================================== */}
      {(isCreateOpen || isEditOpen) && (
        <div
          className="um-modal-backdrop no-print"
          onClick={() => !submitting && (setIsCreateOpen(false), setIsEditOpen(false))}
        >
          <div
            className="um-modal-dialog modal-quotation"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="invoice-modal-title"
          >
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1z" />
                    <line x1="8" y1="8" x2="16" y2="8" />
                    <line x1="8" y1="12" x2="16" y2="12" />
                  </svg>
                </div>
                <div>
                  <h3 id="invoice-modal-title" className="um-modal-title">
                    {isEditOpen ? `Edit Invoice ${formatInvoiceNo(form.id)}` : 'Create New Invoice'}
                  </h3>
                  <p className="um-modal-subtitle">
                    Select party, site, and billing period to calculate rental charges from Taken &amp; Return challans
                  </p>
                </div>
              </div>

              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => !submitting && (setIsCreateOpen(false), setIsEditOpen(false))}
                disabled={submitting}
                aria-label="Close dialog"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            {editLoading ? (
              <div className="um-loading-state" style={{ minHeight: 260 }}>
                <div className="spinner spinner-primary" style={{ width: 28, height: 28 }} />
                <span>Loading invoice data...</span>
              </div>
            ) : (
              <form onSubmit={handleSaveSubmit}>
                <div className="um-modal-body" style={{ maxHeight: 'calc(88vh - 120px)', overflowY: 'auto' }}>
                  {/* Row 1: Searchable Party & Searchable Site */}
                  <div className="um-form-grid-2" style={{ gap: 14 }}>
                    {/* Party Combobox */}
                    <div className="um-form-group combobox-container" ref={partyBoxRef} style={{ position: 'relative' }}>
                      <label className="um-form-label">
                        Party Name
                        <span className="required-badge">* Required</span>
                        {partiesLoading && (
                          <span style={{ fontSize: '0.74rem', color: '#0284c7', marginLeft: 8 }}>Loading...</span>
                        )}
                      </label>
                      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                        <input
                          type="text"
                          className={`um-form-input no-icon ${formErrors.party_id ? 'has-error' : ''}`}
                          placeholder="Search & select party..."
                          value={partySearch}
                          style={{ paddingRight: partySearch ? '58px' : '34px' }}
                          onChange={(e) => {
                            setPartySearch(e.target.value);
                            setPartyDropdownOpen(true);
                            setPartyHighlightIdx(0);
                            if (form.party_id) {
                              setForm((prev) => ({ ...prev, party_id: '', site_id: '' }));
                              setSites([]);
                              setSiteSearch('');
                              setItems([]);
                            }
                          }}
                          onFocus={() => {
                            setPartyDropdownOpen(true);
                            setPartyHighlightIdx(-1);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'ArrowDown') {
                              e.preventDefault();
                              setPartyDropdownOpen(true);
                              setPartyHighlightIdx((p) => (p < filteredParties.length - 1 ? p + 1 : 0));
                            } else if (e.key === 'ArrowUp') {
                              e.preventDefault();
                              setPartyHighlightIdx((p) => (p > 0 ? p - 1 : filteredParties.length - 1));
                            } else if (e.key === 'Enter' && partyDropdownOpen && partyHighlightIdx >= 0 && filteredParties[partyHighlightIdx]) {
                              e.preventDefault();
                              handleSelectParty(filteredParties[partyHighlightIdx]);
                            } else if (e.key === 'Escape') {
                              setPartyDropdownOpen(false);
                            }
                          }}
                        />
                        <div style={{ position: 'absolute', right: 8, display: 'flex', alignItems: 'center', gap: 2 }}>
                          {partySearch && (
                            <button
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                handleSelectParty(null);
                              }}
                              style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#94a3b8', padding: 4 }}
                              title="Clear party"
                            >
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                                <line x1="18" y1="6" x2="6" y2="18" />
                                <line x1="6" y1="6" x2="18" y2="18" />
                              </svg>
                            </button>
                          )}
                          <button
                            type="button"
                            tabIndex={-1}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setPartyDropdownOpen((v) => !v);
                            }}
                            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#64748b', padding: 4 }}
                          >
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <polyline points="6 9 12 15 18 9" />
                            </svg>
                          </button>
                        </div>
                      </div>
                      {formErrors.party_id && <span className="um-input-error">{formErrors.party_id}</span>}

                      {partyDropdownOpen && (
                        <div
                          className="combobox-dropdown-menu"
                          style={{
                            position: 'absolute',
                            top: 'calc(100% + 4px)',
                            left: 0,
                            right: 0,
                            background: '#ffffff',
                            borderRadius: 8,
                            border: '1.5px solid #cbd5e1',
                            boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.14)',
                            zIndex: 1050,
                            maxHeight: 220,
                            overflowY: 'auto',
                            padding: '4px 0',
                          }}
                        >
                          {filteredParties.length > 0 ? (
                            filteredParties.map((p, idx) => {
                              const isSel = String(form.party_id) === String(p.id);
                              const isHi = idx === partyHighlightIdx;
                              return (
                                <div
                                  key={p.id}
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    handleSelectParty(p);
                                  }}
                                  onMouseEnter={() => setPartyHighlightIdx(idx)}
                                  style={{
                                    padding: '8px 14px',
                                    fontSize: '0.88rem',
                                    cursor: 'pointer',
                                    color: isSel ? '#1d4ed8' : '#1e293b',
                                    fontWeight: isSel ? 600 : 400,
                                    background: isHi ? '#f1f5f9' : isSel ? '#eff6ff' : 'transparent',
                                  }}
                                >
                                  <div>{p.party_name}</div>
                                  {(p.place || p.mobile) && (
                                    <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                                      {[p.place, p.mobile].filter(Boolean).join(' • ')}
                                    </div>
                                  )}
                                </div>
                              );
                            })
                          ) : (
                            <div style={{ padding: '10px 14px', color: '#64748b', fontSize: '0.84rem', textAlign: 'center' }}>
                              No parties found
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Site Combobox */}
                    <div className="um-form-group combobox-container" ref={siteBoxRef} style={{ position: 'relative' }}>
                      <label className="um-form-label">
                        Site Name / Address
                        <span className="required-badge">* Required</span>
                        {sitesLoading && (
                          <span style={{ fontSize: '0.74rem', color: '#0284c7', marginLeft: 8 }}>Loading sites...</span>
                        )}
                      </label>
                      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                        <input
                          type="text"
                          className={`um-form-input no-icon ${formErrors.site_id ? 'has-error' : ''}`}
                          placeholder={
                            !form.party_id
                              ? 'Select a party first...'
                              : sitesLoading
                              ? 'Loading sites...'
                              : 'Search & select site...'
                          }
                          value={siteSearch}
                          disabled={!form.party_id || sitesLoading}
                          style={{ paddingRight: siteSearch ? '58px' : '34px' }}
                          onChange={(e) => {
                            setSiteSearch(e.target.value);
                            setSiteDropdownOpen(true);
                            setSiteHighlightIdx(0);
                          }}
                          onFocus={() => {
                            if (form.party_id) {
                              setSiteDropdownOpen(true);
                              setSiteHighlightIdx(-1);
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'ArrowDown') {
                              e.preventDefault();
                              setSiteDropdownOpen(true);
                              setSiteHighlightIdx((p) => (p < filteredSites.length - 1 ? p + 1 : 0));
                            } else if (e.key === 'ArrowUp') {
                              e.preventDefault();
                              setSiteHighlightIdx((p) => (p > 0 ? p - 1 : filteredSites.length - 1));
                            } else if (e.key === 'Enter' && siteDropdownOpen && siteHighlightIdx >= 0 && filteredSites[siteHighlightIdx]) {
                              e.preventDefault();
                              handleSelectSite(filteredSites[siteHighlightIdx]);
                            } else if (e.key === 'Escape') {
                              setSiteDropdownOpen(false);
                            }
                          }}
                        />
                        <div style={{ position: 'absolute', right: 8, display: 'flex', alignItems: 'center', gap: 2 }}>
                          {siteSearch && form.party_id && (
                            <button
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                handleSelectSite(null);
                              }}
                              style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#94a3b8', padding: 4 }}
                              title="Clear site"
                            >
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                                <line x1="18" y1="6" x2="6" y2="18" />
                                <line x1="6" y1="6" x2="18" y2="18" />
                              </svg>
                            </button>
                          )}
                          <button
                            type="button"
                            tabIndex={-1}
                            disabled={!form.party_id}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              if (form.party_id) setSiteDropdownOpen((v) => !v);
                            }}
                            style={{ background: 'transparent', border: 'none', cursor: form.party_id ? 'pointer' : 'not-allowed', color: '#64748b', padding: 4 }}
                          >
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <polyline points="6 9 12 15 18 9" />
                            </svg>
                          </button>
                        </div>
                      </div>
                      {formErrors.site_id && <span className="um-input-error">{formErrors.site_id}</span>}

                      {siteDropdownOpen && form.party_id && (
                        <div
                          className="combobox-dropdown-menu"
                          style={{
                            position: 'absolute',
                            top: 'calc(100% + 4px)',
                            left: 0,
                            right: 0,
                            background: '#ffffff',
                            borderRadius: 8,
                            border: '1.5px solid #cbd5e1',
                            boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.14)',
                            zIndex: 1050,
                            maxHeight: 220,
                            overflowY: 'auto',
                            padding: '4px 0',
                          }}
                        >
                          {filteredSites.length > 0 ? (
                            filteredSites.map((s, idx) => {
                              const isSel = String(form.site_id) === String(s.id);
                              const isHi = idx === siteHighlightIdx;
                              return (
                                <div
                                  key={s.id}
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    handleSelectSite(s);
                                  }}
                                  onMouseEnter={() => setSiteHighlightIdx(idx)}
                                  style={{
                                    padding: '8px 14px',
                                    fontSize: '0.88rem',
                                    cursor: 'pointer',
                                    color: isSel ? '#1d4ed8' : '#1e293b',
                                    fontWeight: isSel ? 600 : 400,
                                    background: isHi ? '#f1f5f9' : isSel ? '#eff6ff' : 'transparent',
                                  }}
                                >
                                  <div>{s.site_address1 || `Site #${s.id}`}</div>
                                  <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                                    {[s.place, s.state].filter(Boolean).join(' • ')}
                                  </div>
                                </div>
                              );
                            })
                          ) : (
                            <div style={{ padding: '10px 14px', color: '#64748b', fontSize: '0.84rem', textAlign: 'center' }}>
                              No sites found for selected party
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Row 2: Invoice Date, From Date, To Date */}
                  <div
                    className="um-form-grid-3"
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
                      gap: 14,
                      background: '#f8fafc',
                      padding: '12px 16px',
                      borderRadius: 10,
                      border: '1px solid #e2e8f0',
                    }}
                  >
                    <div className="um-form-group" style={{ marginBottom: 0 }}>
                      <label className="um-form-label" htmlFor="invoice-date-input">
                        Invoice Date <span className="required-badge">*</span>
                      </label>
                      <input
                        id="invoice-date-input"
                        type="date"
                        className={`um-form-input no-icon ${formErrors.invoice_date ? 'has-error' : ''}`}
                        style={{ background: '#fff', height: 38 }}
                        value={form.invoice_date}
                        onChange={(e) => {
                          setForm({ ...form, invoice_date: e.target.value });
                          setFormErrors((p) => ({ ...p, invoice_date: undefined }));
                        }}
                        required
                      />
                      {formErrors.invoice_date && <span className="um-input-error">{formErrors.invoice_date}</span>}
                    </div>

                    <div className="um-form-group" style={{ marginBottom: 0 }}>
                      <label className="um-form-label" htmlFor="invoice-from-date-input">
                        From Date <span className="required-badge">*</span>
                      </label>
                      <input
                        id="invoice-from-date-input"
                        type="date"
                        className={`um-form-input no-icon ${formErrors.from_date ? 'has-error' : ''}`}
                        style={{ background: '#fff', height: 38 }}
                        value={form.from_date}
                        onChange={(e) => {
                          const newFrom = e.target.value;
                          setFromDateTouched(true);
                          setForm((prev) => ({ ...prev, from_date: newFrom }));
                          setFormErrors((p) => ({ ...p, from_date: undefined }));
                          if (form.site_id && newFrom && form.to_date && form.to_date >= newFrom) {
                            runRentalCalculation({
                              siteId: form.site_id,
                              fromDate: newFrom,
                              toDate: form.to_date,
                              syncFromDate: false,
                            });
                          }
                        }}
                        required
                      />
                      {formErrors.from_date && <span className="um-input-error">{formErrors.from_date}</span>}
                    </div>

                    <div className="um-form-group" style={{ marginBottom: 0 }}>
                      <label className="um-form-label" htmlFor="invoice-to-date-input">
                        To Date <span className="required-badge">*</span>
                      </label>
                      <input
                        id="invoice-to-date-input"
                        type="date"
                        className={`um-form-input no-icon ${formErrors.to_date ? 'has-error' : ''}`}
                        style={{ background: '#fff', height: 38 }}
                        value={form.to_date}
                        onChange={(e) => {
                          const newTo = e.target.value;
                          setForm((prev) => ({ ...prev, to_date: newTo }));
                          setFormErrors((p) => ({ ...p, to_date: undefined }));
                          if (form.site_id && newTo && (!form.from_date || newTo >= form.from_date)) {
                            runRentalCalculation({
                              siteId: form.site_id,
                              fromDate: fromDateTouched ? form.from_date : '',
                              toDate: newTo,
                              syncFromDate: !fromDateTouched,
                            });
                          }
                        }}
                        required
                      />
                      {formErrors.to_date && <span className="um-input-error">{formErrors.to_date}</span>}
                    </div>
                  </div>

                  {/* Calculation status / error alert */}
                  {formErrors.items && (
                    <div className="profile-toast-error" style={{ padding: '10px 14px', borderRadius: 8, fontSize: '0.85rem' }}>
                      {formErrors.items}
                    </div>
                  )}

                  {calcMeta && (
                    <div
                      style={{
                        background: '#eff6ff',
                        border: '1px solid #bfdbfe',
                        color: '#1e40af',
                        borderRadius: 8,
                        padding: '8px 14px',
                        fontSize: '0.82rem',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 8,
                      }}
                    >
                      <span>
                        Calculated using <strong>{calcMeta.taken_lots_count}</strong> Taken lot(s) and{' '}
                        <strong>{calcMeta.return_entries_count}</strong> Return entry(ies) for the selected site (FIFO rental allocation).
                      </span>
                    </div>
                  )}

                  {/* Row 3: Invoice Material Items Table */}
                  <div className="quotation-items-container">
                    <div className="quotation-items-header" style={{ flexWrap: 'wrap', gap: 8 }}>
                      <div className="quotation-items-title">
                        <span>Invoice Material Items ({items.length})</span>
                        {calculating && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.8rem', color: '#2563eb' }}>
                            <div className="spinner spinner-primary" style={{ width: 14, height: 14, borderWidth: 2 }} />
                            Calculating from Challans...
                          </span>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ padding: '6px 12px', fontSize: '0.82rem' }}
                          disabled={!form.site_id || calculating}
                          onClick={() =>
                            runRentalCalculation({
                              siteId: form.site_id,
                              fromDate: form.from_date,
                              toDate: form.to_date,
                              syncFromDate: !form.from_date,
                            })
                          }
                        >
                          Recalculate from Challans
                        </button>
                        <button
                          type="button"
                          className="btn-primary"
                          style={{ padding: '6px 12px', fontSize: '0.82rem' }}
                          onClick={handleAddEmptyRow}
                        >
                          + Add Row
                        </button>
                      </div>
                    </div>

                    <div className="quotation-items-table-wrap">
                      <table className="quotation-items-table" style={{ minWidth: 880 }}>
                        <thead>
                          <tr>
                            <th style={{ width: 42, textAlign: 'center' }}>#</th>
                            <th style={{ minWidth: 210 }}>Material Name</th>
                            <th style={{ width: 138 }}>From Date</th>
                            <th style={{ width: 138 }}>To Date</th>
                            <th style={{ width: 82, textAlign: 'center' }}>Days</th>
                            <th style={{ width: 88, textAlign: 'center' }}>Qty</th>
                            <th style={{ width: 108, textAlign: 'right' }}>Rate (₹/day)</th>
                            <th style={{ width: 125, textAlign: 'right' }}>Amount (₹)</th>
                            <th style={{ width: 56, textAlign: 'center' }}>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {items.length === 0 ? (
                            <tr>
                              <td colSpan={9} style={{ textAlign: 'center', padding: '24px 14px', color: '#64748b' }}>
                                {!form.site_id
                                  ? 'Select a Party and Site to automatically populate rental materials from Taken & Return challans.'
                                  : calculating
                                  ? 'Calculating material quantities and dates...'
                                  : 'No rental material items found for the selected site and period. You can adjust the date range or click "+ Add Row".'}
                              </td>
                            </tr>
                          ) : (
                            items.map((row, idx) => {
                              const rowKeyCombo = `${row.material}|${row.from_date}|${row.to_date}`;
                              const isDup = duplicateKeysSet.has(rowKeyCombo);

                              return (
                                <tr
                                  key={row.rowKey || idx}
                                  style={isDup ? { background: '#fef2f2' } : undefined}
                                >
                                  <td style={{ textAlign: 'center', color: '#64748b' }}>{idx + 1}</td>
                                  <td>
                                    <TableMaterialCombobox
                                      value={row.material}
                                      materialName={row.material_name}
                                      materials={materials}
                                      materialsLoading={materialsLoading}
                                      onChange={(matId) => handleMaterialChange(idx, matId)}
                                      placeholder="Select material..."
                                      required
                                    />
                                    {isDup && (
                                      <div style={{ color: '#dc2626', fontSize: '0.72rem', marginTop: 2 }}>
                                        Duplicate material + date range
                                      </div>
                                    )}
                                  </td>
                                  <td>
                                    <input
                                      type="date"
                                      className="quotation-table-input"
                                      value={row.from_date}
                                      onChange={(e) => updateItemRow(idx, { from_date: e.target.value })}
                                      required
                                    />
                                  </td>
                                  <td>
                                    <input
                                      type="date"
                                      className="quotation-table-input"
                                      value={row.to_date}
                                      onChange={(e) => updateItemRow(idx, { to_date: e.target.value })}
                                      required
                                    />
                                  </td>
                                  <td>
                                    <input
                                      type="number"
                                      min="0"
                                      step="1"
                                      className="quotation-table-input"
                                      style={{ textAlign: 'center' }}
                                      value={row.days}
                                      onChange={(e) =>
                                        updateItemRow(idx, {
                                          days: e.target.value.replace(/[^0-9]/g, ''),
                                        })
                                      }
                                      required
                                    />
                                  </td>
                                  <td>
                                    <input
                                      type="number"
                                      min="1"
                                      step="1"
                                      className="quotation-table-input"
                                      style={{ textAlign: 'center' }}
                                      value={row.qty}
                                      onChange={(e) =>
                                        updateItemRow(idx, {
                                          qty: e.target.value.replace(/[^0-9]/g, ''),
                                        })
                                      }
                                      required
                                    />
                                  </td>
                                  <td>
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      className="quotation-table-input"
                                      style={{ textAlign: 'right' }}
                                      value={row.rate}
                                      onChange={(e) =>
                                        updateItemRow(idx, { rate: sanitizeDecimal(e.target.value) })
                                      }
                                      required
                                    />
                                  </td>
                                  <td style={{ textAlign: 'right' }}>
                                    <span className="quotation-amount-badge" style={{ display: 'inline-block', padding: '5px 8px', borderRadius: 6 }}>
                                      {formatCurrency(row.amount)}
                                    </span>
                                  </td>
                                  <td style={{ textAlign: 'center' }}>
                                    <button
                                      type="button"
                                      className="um-action-btn delete-btn"
                                      title="Remove row"
                                      onClick={() => handleRemoveRow(idx)}
                                    >
                                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                        <polyline points="3 6 5 6 21 6" />
                                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                                      </svg>
                                    </button>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Row 4: Invoice Calculation Section */}
                  <div className="invoice-calc-grid">
                    <div className="invoice-calc-card">
                      <span className="invoice-calc-label">Taxable Amount</span>
                      <span className="invoice-calc-value">{formatCurrency(totals.taxable_amount)}</span>
                    </div>

                    <div className="invoice-calc-card">
                      <label className="invoice-calc-label" htmlFor="invoice-gst-pct-input">
                        GST Percentage (%)
                      </label>
                      <input
                        id="invoice-gst-pct-input"
                        type="text"
                        inputMode="decimal"
                        className={`um-form-input no-icon ${formErrors.gst_value ? 'has-error' : ''}`}
                        style={{ height: 36, fontWeight: 700, background: '#fff' }}
                        value={form.gst_value}
                        onChange={(e) => {
                          setForm({ ...form, gst_value: sanitizeDecimal(e.target.value) });
                          setFormErrors((p) => ({ ...p, gst_value: undefined }));
                        }}
                        placeholder="0"
                      />
                      {formErrors.gst_value && <span className="um-input-error">{formErrors.gst_value}</span>}
                    </div>

                    <div className="invoice-calc-card">
                      <span className="invoice-calc-label">
                        Total GST Value
                        {selectedSite?.SGST_CGST ? ' (CGST+SGST)' : selectedSite?.IGST ? ' (IGST)' : ''}
                      </span>
                      <span className="invoice-calc-value">{formatCurrency(totals.total_gst_value)}</span>
                    </div>

                    <div className="invoice-calc-card invoice-calc-total">
                      <span className="invoice-calc-label">Invoice Total</span>
                      <span className="invoice-calc-value">{formatCurrency(totals.invoice_total)}</span>
                    </div>
                  </div>
                </div>

                <div className="um-modal-footer">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => (setIsCreateOpen(false), setIsEditOpen(false))}
                    disabled={submitting}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn-primary"
                    disabled={submitting || calculating}
                    id="save-invoice-btn"
                  >
                    {submitting ? (
                      <>
                        <div className="spinner" style={{ width: 15, height: 15, borderWidth: 2 }} />
                        <span>{isEditOpen ? 'Updating...' : 'Saving...'}</span>
                      </>
                    ) : (
                      <span>{isEditOpen ? 'Update Invoice' : 'Save Invoice'}</span>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ========================================== */}
      {/* MODAL: VIEW / PRINT TAX INVOICE            */}
      {/* ========================================== */}
      {isViewOpen && activeInvoice && (
        <div
          className="um-modal-backdrop invoice-print-backdrop"
          onClick={() => setIsViewOpen(false)}
        >
          <div
            className="um-modal-dialog modal-quotation invoice-print-dialog"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="um-modal-header no-print">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1z" />
                    <line x1="8" y1="8" x2="16" y2="8" />
                    <line x1="8" y1="12" x2="16" y2="12" />
                  </svg>
                </div>
                <div>
                  <h3 className="um-modal-title">
                    Tax Invoice — {activeInvoice.invoice_no || formatInvoiceNo(activeInvoice.id)}
                  </h3>
                  <p className="um-modal-subtitle">A4 Print &amp; PDF Preview</p>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ padding: '7px 14px', fontSize: '0.84rem' }}
                  onClick={() => window.print()}
                  id="print-invoice-btn"
                >
                  Print
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ padding: '7px 14px', fontSize: '0.84rem' }}
                  onClick={() => handleDownloadPdf(activeInvoice)}
                  disabled={downloadingId === activeInvoice.id}
                  id="modal-download-invoice-pdf-btn"
                >
                  {downloadingId === activeInvoice.id ? 'Generating PDF...' : 'Download PDF'}
                </button>
                <button
                  type="button"
                  className="um-modal-close-btn"
                  onClick={() => setIsViewOpen(false)}
                  aria-label="Close preview"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>
            </div>

            <div className="um-modal-body invoice-preview-scroll" style={{ background: '#e2e8f0', padding: '20px' }}>
              {viewLoading ? (
                <div className="um-loading-state" style={{ minHeight: 240, background: '#fff', borderRadius: 8 }}>
                  <div className="spinner spinner-primary" style={{ width: 28, height: 28 }} />
                  <span>Loading Tax Invoice...</span>
                </div>
              ) : (
                <TaxInvoicePreview
                  invoice={activeInvoice}
                  items={activeInvoice.items || []}
                  company={activeCompany || companyInfo || {}}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* ========================================== */}
      {/* MODAL: DELETE INVOICE CONFIRMATION         */}
      {/* ========================================== */}
      {isDeleteOpen && activeInvoice && (
        <div className="um-modal-backdrop no-print" onClick={() => !submitting && setIsDeleteOpen(false)}>
          <div
            className="um-modal-dialog"
            style={{ maxWidth: 440 }}
            onClick={(e) => e.stopPropagation()}
            role="alertdialog"
            aria-modal="true"
          >
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon" style={{ background: '#fee2e2', color: '#dc2626' }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M3 6h18" />
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                  </svg>
                </div>
                <div>
                  <h3 className="um-modal-title">Delete Invoice</h3>
                  <p className="um-modal-subtitle">This action cannot be undone</p>
                </div>
              </div>
              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => !submitting && setIsDeleteOpen(false)}
                disabled={submitting}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <div className="um-modal-body" style={{ padding: '18px 22px' }}>
              <p style={{ margin: 0, color: '#334155', fontSize: '0.92rem', lineHeight: 1.5 }}>
                Are you sure you want to delete invoice{' '}
                <strong>{activeInvoice.invoice_no || formatInvoiceNo(activeInvoice.id)}</strong> for{' '}
                <strong>{activeInvoice.party_name}</strong>? All associated invoice items will be removed.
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
                className="btn-primary"
                style={{ background: '#dc2626', borderColor: '#dc2626' }}
                onClick={handleConfirmDelete}
                disabled={submitting}
              >
                {submitting ? 'Deleting...' : 'Delete Invoice'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
