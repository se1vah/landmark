'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import ToastNotification from '@/components/ToastNotification';
import TableMaterialCombobox from '@/components/TableMaterialCombobox';
import SiteWiseMaterialStock from '@/components/SiteWiseMaterialStock';
import TablePaginationBar from '@/components/TablePaginationBar';
import { usePermissions } from '@/components/PermissionContext';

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

// Sanitizes integer quantity input (non-negative whole numbers only)
const sanitizeNonNegativeInt = (val) => {
  if (val === undefined || val === null) return '';
  return String(val).replace(/[^0-9]/g, '');
};

export default function StockInformationView() {
  const { canCreate, canEdit, canDelete } = usePermissions();
  // ==========================================
  // STATE: STOCK RECORDS & MATERIALS
  // ==========================================
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  // Materials for table columns (id_asc) and Add Stock dropdown (name_asc)
  const [tableMaterials, setTableMaterials] = useState([]);
  const [materialsLoading, setMaterialsLoading] = useState(false);

  // Parties / Vendors list from Parties API (/api/parties?type=all)
  const [allParties, setAllParties] = useState([]);
  const [vendorsLoading, setVendorsLoading] = useState(false);

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Tab navigation: 'purchased' | 'issued'
  const [activeTab, setActiveTab] = useState('purchased');
  const [issuedCount, setIssuedCount] = useState(null);

  const handleTabChange = (tab) => {
    setActiveTab(tab);
  };

  // ==========================================
  // STATE: TOAST NOTIFICATIONS
  // ==========================================
  const [notification, setNotification] = useState(null);

  const showToast = (message, type = 'success') => {
    setNotification({ type, message });
    setTimeout(() => {
      setNotification((curr) => (curr?.message === message ? null : curr));
    }, 4500);
  };

  // ==========================================
  // STATE: ADD / EDIT STOCK MODAL
  // ==========================================
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingPurchaseId, setEditingPurchaseId] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [formErrors, setFormErrors] = useState({});

  const initialFormState = {
    party_id: '',
    party_name: '',
    contact: '',
    advance_paid: '',
    remarks: '',
  };
  const [form, setForm] = useState(initialFormState);

  const createEmptyMaterialRow = () => ({
    id: Date.now() + Math.random(),
    material_id: '',
    material_name: '',
    qty: '',
  });
  const [materialRows, setMaterialRows] = useState([createEmptyMaterialRow()]);

  // Party Name Combobox state (allows both Vendor selection AND custom entry)
  const [partyComboboxOpen, setPartyComboboxOpen] = useState(false);
  const [partyHighlightedIndex, setPartyHighlightedIndex] = useState(-1);
  const partyComboboxRef = useRef(null);

  // ==========================================
  // STATE: VIEW INDIVIDUAL STOCK MODAL
  // ==========================================
  const [isViewOpen, setIsViewOpen] = useState(false);
  const [viewLoading, setViewLoading] = useState(false);
  const [activeStockRecord, setActiveStockRecord] = useState(null);

  // ==========================================
  // STATE: DELETE STOCK CONFIRMATION MODAL
  // ==========================================
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [deletingRecord, setDeletingRecord] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // ==========================================
  // STATE: DELETE INDIVIDUAL PURCHASE ENTRY MODAL
  // ==========================================
  const [isDeleteEntryOpen, setIsDeleteEntryOpen] = useState(false);
  const [deletingPurchaseEntry, setDeletingPurchaseEntry] = useState(null);
  const [deletingEntry, setDeletingEntry] = useState(false);

  // ==========================================
  // FORMATTING HELPERS
  // ==========================================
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

  const formatDateTime = (isoString) => {
    if (!isoString) return '—';
    try {
      const d = new Date(isoString);
      if (isNaN(d.getTime())) return '—';
      return d.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return '—';
    }
  };

  // ==========================================
  // DATA FETCHING
  // ==========================================
  const fetchStockRecords = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/stock-information');
      const data = await res.json();
      if (data.success && Array.isArray(data.records)) {
        setRecords(data.records);
      } else {
        showToast(data.message || 'Failed to load stock information.', 'error');
      }
    } catch (err) {
      console.error('Failed to fetch stock information:', err);
      showToast('Network error while loading stock information.', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchMaterials = useCallback(async () => {
    try {
      setMaterialsLoading(true);
      const res = await fetch('/api/materials?sort=id_asc');
      const data = await res.json();
      if (data.success && Array.isArray(data.materials)) {
        setTableMaterials(data.materials);
      }
    } catch (err) {
      console.error('Failed to fetch materials:', err);
    } finally {
      setMaterialsLoading(false);
    }
  }, []);

  const fetchVendors = useCallback(async () => {
    try {
      setVendorsLoading(true);
      const res = await fetch('/api/parties?type=all');
      const data = await res.json();
      if (data.success && Array.isArray(data.parties)) {
        const sorted = [...data.parties]
          .filter((p) => (p.party_name || '').trim())
          .sort((a, b) =>
            (a.party_name || '').localeCompare(b.party_name || '', undefined, { sensitivity: 'base' })
          );
        setAllParties(sorted);
      }
    } catch (err) {
      console.error('Failed to fetch vendors:', err);
    } finally {
      setVendorsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStockRecords();
    fetchMaterials();
    fetchVendors();
  }, [fetchStockRecords, fetchMaterials, fetchVendors]);

  // Close Party Name dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (partyComboboxRef.current && !partyComboboxRef.current.contains(e.target)) {
        setPartyComboboxOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Alphabetically sorted materials for Add Stock Material combobox
  const dropdownMaterials = useMemo(() => {
    return [...tableMaterials].sort((a, b) =>
      (a.material_name || '').localeCompare(b.material_name || '', undefined, { sensitivity: 'base' })
    );
  }, [tableMaterials]);

  // Dynamic material columns for main table (from existing Material API + any extra material in records)
  const displayColumnsMaterials = useMemo(() => {
    const byId = new Map();
    const list = [];

    tableMaterials.forEach((m) => {
      const id = Number(m.id);
      if (!byId.has(id)) {
        byId.set(id, true);
        list.push({ id, material_name: m.material_name });
      }
    });

    records.forEach((rec) => {
      (rec.materials || []).forEach((m) => {
        const id = Number(m.material_id);
        if (!byId.has(id)) {
          byId.set(id, true);
          list.push({ id, material_name: m.material_name });
        }
      });
    });

    return list;
  }, [tableMaterials, records]);

  // Map party_id -> Party record from Parties table
  const partiesById = useMemo(() => {
    const map = new Map();
    allParties.forEach((p) => {
      if (p.id !== undefined && p.id !== null) {
        map.set(Number(p.id), p);
      }
    });
    return map;
  }, [allParties]);

  // Vendors filtered from Parties table for Add/Edit Stock combobox
  const vendorsList = useMemo(() => {
    return allParties.filter((p) => (p.type || '').toLowerCase() === 'vendor');
  }, [allParties]);

  // Resolves Party Name using party_id from the Parties table, falling back to record's party_name
  const getPartyDisplayName = useCallback(
    (rec) => {
      if (!rec) return 'Unnamed Party';
      if (rec.party_id !== undefined && rec.party_id !== null) {
        const matched = partiesById.get(Number(rec.party_id));
        if (matched && (matched.party_name || '').trim()) {
          return matched.party_name.trim();
        }
      }
      return (rec.party_name || '').trim() || 'Unnamed Party';
    },
    [partiesById]
  );

  // Filtered stock records for search
  const filteredRecords = useMemo(() => {
    if (!search.trim()) return records;
    const q = search.toLowerCase().trim();
    return records.filter((rec) => {
      const pName = getPartyDisplayName(rec).toLowerCase();
      const contact = (rec.contact || '').toLowerCase();
      const remarks = (rec.remarks || '').toLowerCase();
      const matMatch = (rec.materials || []).some(
        (m) => (m.material_name || '').toLowerCase().includes(q) && Number(m.qty) > 0
      );
      return pName.includes(q) || contact.includes(q) || remarks.includes(q) || matMatch;
    });
  }, [records, search]);

  // Reset pagination when search or page size changes
  useEffect(() => {
    setCurrentPage(1);
  }, [search, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);

  const paginatedRecords = useMemo(() => {
    const start = (safeCurrentPage - 1) * pageSize;
    return filteredRecords.slice(start, start + pageSize);
  }, [filteredRecords, safeCurrentPage, pageSize]);

  // Total Stock Quantity per material column and grand Material Count across filtered party rows
  const { totalByMaterialId, grandTotalMaterialCount } = useMemo(() => {
    const totals = {};
    let grandTotal = 0;
    displayColumnsMaterials.forEach((m) => {
      totals[m.id] = 0;
    });
    filteredRecords.forEach((rec) => {
      const qMap = rec.quantitiesByMaterialId || {};
      let rowTotal = 0;
      Object.entries(qMap).forEach(([matId, qty]) => {
        const numericQty = Number(qty) || 0;
        totals[Number(matId)] = (totals[Number(matId)] || 0) + numericQty;
        rowTotal += numericQty;
      });
      grandTotal += rec.total_qty !== undefined ? Number(rec.total_qty) || 0 : rowTotal;
    });
    return { totalByMaterialId: totals, grandTotalMaterialCount: grandTotal };
  }, [displayColumnsMaterials, filteredRecords]);

  // Filtered vendor options for Party Name combobox
  const filteredVendors = useMemo(() => {
    const q = (form.party_name || '').trim().toLowerCase();
    if (!q) return vendorsList;
    return vendorsList.filter((v) => (v.party_name || '').toLowerCase().includes(q));
  }, [vendorsList, form.party_name]);

  // Count duplicate vendor names so combobox can display disambiguating details when needed
  const vendorNameCounts = useMemo(() => {
    const counts = new Map();
    vendorsList.forEach((v) => {
      const key = (v.party_name || '').trim().toLowerCase();
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    return counts;
  }, [vendorsList]);

  // ==========================================
  // HANDLERS: VENDOR NAME COMBOBOX
  // Allows selecting vendor (by party_id) OR keeping custom vendor name
  // Automatically populates Contact / Mobile Number from the selected vendor
  // ==========================================
  const handleSelectVendor = async (vendor) => {
    const selectedId = String(vendor.id);
    const cachedMobile = (vendor.mobile || '').trim();
    setForm((prev) => ({
      ...prev,
      party_id: selectedId,
      party_name: (vendor.party_name || '').trim(),
      contact: cachedMobile,
    }));
    setPartyComboboxOpen(false);
    setPartyHighlightedIndex(-1);
    if (formErrors.party_name) {
      setFormErrors((prev) => ({ ...prev, party_name: null }));
    }

    // Fetch latest vendor details to ensure mobile number matches the database record
    if (vendor.id) {
      try {
        const res = await fetch(`/api/parties/${vendor.id}`);
        const data = await res.json();
        const vendorRecord = data.vendor || data.party;
        if (res.ok && data.success && vendorRecord) {
          const fetchedMobile = (vendorRecord.mobile || '').trim();
          setForm((prev) =>
            String(prev.party_id) === selectedId
              ? { ...prev, contact: fetchedMobile }
              : prev
          );
        }
      } catch (err) {
        console.error('Failed to fetch vendor mobile number:', err);
      }
    }
  };

  const handlePartyNameKeyDown = (e) => {
    if (!partyComboboxOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      setPartyComboboxOpen(true);
      setPartyHighlightedIndex(0);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setPartyHighlightedIndex((prev) =>
        prev < filteredVendors.length - 1 ? prev + 1 : 0
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setPartyHighlightedIndex((prev) =>
        prev > 0 ? prev - 1 : filteredVendors.length - 1
      );
    } else if (e.key === 'Enter') {
      if (partyComboboxOpen && partyHighlightedIndex >= 0 && partyHighlightedIndex < filteredVendors.length) {
        e.preventDefault();
        handleSelectVendor(filteredVendors[partyHighlightedIndex]);
      } else {
        setPartyComboboxOpen(false);
      }
    } else if (e.key === 'Escape') {
      setPartyComboboxOpen(false);
    }
  };

  // ==========================================
  // HANDLERS: DYNAMIC ADD STOCK MATERIALS TABLE
  // ==========================================
  const getAvailableMaterialsForRow = (rowIndex) => {
    const selectedInOtherRows = new Set(
      materialRows
        .filter((_, idx) => idx !== rowIndex)
        .map((r) => String(r.material_id || ''))
        .filter(Boolean)
    );
    return dropdownMaterials.filter((m) => !selectedInOtherRows.has(String(m.id)));
  };

  const handleMaterialRowChange = (index, field, value) => {
    setMaterialRows((prev) => {
      const next = [...prev];
      const current = { ...next[index] };

      if (field === 'material_id') {
        if (value) {
          const isDuplicate = prev.some(
            (r, idx) => idx !== index && String(r.material_id) === String(value)
          );
          if (isDuplicate) {
            showToast('This material is already selected in another row.', 'error');
            return prev;
          }
          const foundMat = dropdownMaterials.find((m) => String(m.id) === String(value));
          current.material_id = String(value);
          current.material_name = foundMat?.material_name || '';
        } else {
          current.material_id = '';
          current.material_name = '';
        }
      } else if (field === 'qty') {
        const cleanQty = sanitizeNonNegativeInt(value);
        current.qty = cleanQty;
      }

      next[index] = current;
      return next;
    });

    if (formErrors.items) {
      setFormErrors((prev) => ({ ...prev, items: null }));
    }
  };

  const handleAddMaterialRow = () => {
    setMaterialRows((prev) => [...prev, createEmptyMaterialRow()]);
  };

  const handleRemoveMaterialRow = (index) => {
    setMaterialRows((prev) => {
      if (prev.length <= 1) {
        return [createEmptyMaterialRow()];
      }
      return prev.filter((_, idx) => idx !== index);
    });
    if (formErrors.items) {
      setFormErrors((prev) => ({ ...prev, items: null }));
    }
  };

  // ==========================================
  // HANDLERS: OPEN ADD / EDIT STOCK MODAL & SAVE
  // ==========================================
  const handleOpenAddStock = () => {
    if (!canCreate) return;
    fetchVendors();
    fetchMaterials();
    setEditingPurchaseId(null);
    setForm(initialFormState);
    setMaterialRows([createEmptyMaterialRow()]);
    setFormErrors({});
    setPartyComboboxOpen(false);
    setPartyHighlightedIndex(-1);
    setIsAddOpen(true);
  };

  const handleOpenEditPurchaseEntry = (purchaseEntry) => {
    if (!canEdit) return;
    fetchVendors();
    fetchMaterials();
    setEditingPurchaseId(purchaseEntry.id);
    const resolvedName = getPartyDisplayName(purchaseEntry);
    setForm({
      party_id: purchaseEntry.party_id ? String(purchaseEntry.party_id) : '',
      party_name: resolvedName === 'Unnamed Party' && !purchaseEntry.party_name ? '' : resolvedName,
      contact: purchaseEntry.contact || '',
      advance_paid:
        purchaseEntry.advance_paid !== undefined &&
        purchaseEntry.advance_paid !== null &&
        parseFloat(purchaseEntry.advance_paid) > 0
          ? String(purchaseEntry.advance_paid)
          : '',
      remarks: purchaseEntry.remarks || '',
    });
    setMaterialRows(
      Array.isArray(purchaseEntry.materials) && purchaseEntry.materials.length > 0
        ? purchaseEntry.materials.map((m) => ({
            id: m.id || Date.now() + Math.random(),
            material_id: String(m.material_id),
            material_name: m.material_name || '',
            qty: String(m.qty ?? ''),
          }))
        : [createEmptyMaterialRow()]
    );
    setFormErrors({});
    setPartyComboboxOpen(false);
    setPartyHighlightedIndex(-1);
    setIsAddOpen(true);
  };

  const validateForm = () => {
    const errors = {};

    if (!form.party_name || !form.party_name.trim()) {
      errors.party_name = 'Party Name is required.';
    } else if (form.party_name.trim().length > 100) {
      errors.party_name = 'Party Name cannot exceed 100 characters.';
    }

    if (form.advance_paid !== undefined && form.advance_paid !== null && String(form.advance_paid).trim() !== '') {
      const adv = parseFloat(form.advance_paid);
      if (isNaN(adv) || adv < 0) {
        errors.advance_paid = 'Advance Paid must be a valid non-negative amount.';
      }
    }

    if (!materialRows || materialRows.length === 0) {
      errors.items = 'Please add at least one material item.';
    } else {
      const seenIds = new Set();
      for (let i = 0; i < materialRows.length; i++) {
        const row = materialRows[i];
        if (!row.material_id) {
          errors.items = `Please select a material for row #${i + 1}.`;
          break;
        }
        if (seenIds.has(String(row.material_id))) {
          errors.items = `Duplicate material selected on row #${i + 1}. Each material can only be added once.`;
          break;
        }
        seenIds.add(String(row.material_id));

        const qtyStr = String(row.qty ?? '').trim();
        const qtyNum = Number(qtyStr);
        if (qtyStr === '' || !Number.isInteger(qtyNum) || qtyNum <= 0) {
          errors.items = `Quantity for row #${i + 1}${row.material_name ? ` (${row.material_name})` : ''} must be greater than 0.`;
          break;
        }
      }
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSaveStock = async (e) => {
    e.preventDefault();
    if (submitting) return;

    if (!validateForm()) {
      showToast('Please fix the validation errors before saving.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const trimmedPartyName = form.party_name.trim();
      let resolvedPartyId = form.party_id ? Number(form.party_id) : null;
      if (!resolvedPartyId && trimmedPartyName) {
        const exactMatches = vendorsList.filter(
          (v) => (v.party_name || '').trim().toLowerCase() === trimmedPartyName.toLowerCase()
        );
        if (exactMatches.length === 1) {
          resolvedPartyId = Number(exactMatches[0].id);
        }
      }

      const payload = {
        party_id: resolvedPartyId,
        party_name: trimmedPartyName,
        contact: form.contact ? form.contact.trim() : null,
        advance_paid: form.advance_paid ? parseFloat(form.advance_paid) || 0 : 0,
        remarks: form.remarks ? form.remarks.trim() : null,
        items: materialRows.map((row) => ({
          material_id: Number(row.material_id),
          qty: parseInt(row.qty, 10) || 0,
        })),
      };

      const isEditing = Boolean(editingPurchaseId);
      const endpoint = isEditing ? `/api/stock-information/${editingPurchaseId}` : '/api/stock-information';
      const method = isEditing ? 'PUT' : 'POST';

      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast(data.message || `Failed to ${isEditing ? 'update' : 'save'} stock record.`, 'error');
        return;
      }

      const savedEditId = editingPurchaseId;
      setIsAddOpen(false);
      setEditingPurchaseId(null);
      showToast(
        data.message ||
          (isEditing
            ? `Purchase entry for "${payload.party_name}" updated successfully!`
            : `Stock added successfully for "${payload.party_name}"!`),
        'success'
      );

      // Refresh aggregated Stock Information table and Parties lookup
      await Promise.all([fetchStockRecords(), fetchVendors()]);

      // If View Stock Details modal is open, refresh Individual Purchase Entries & Aggregated Material Quantities
      if (isEditing && isViewOpen && savedEditId) {
        setViewLoading(true);
        try {
          const detailRes = await fetch(`/api/stock-information/${savedEditId}`);
          const detailData = await detailRes.json();
          if (detailData.success && detailData.record) {
            setActiveStockRecord(detailData.record);
          }
        } catch (refreshErr) {
          console.error('Error refreshing purchase entry view details:', refreshErr);
        } finally {
          setViewLoading(false);
        }
      }
    } catch (err) {
      console.error('Error saving stock:', err);
      showToast('Network error while saving stock record.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // ==========================================
  // HANDLER: VIEW INDIVIDUAL STOCK DETAILS
  // ==========================================
  const handleOpenViewStock = async (record) => {
    setActiveStockRecord(record);
    setIsViewOpen(true);
    setViewLoading(true);
    try {
      const res = await fetch(`/api/stock-information/${record.id}`);
      const data = await res.json();
      if (data.success && data.record) {
        setActiveStockRecord(data.record);
      }
    } catch (err) {
      console.error('Error fetching individual stock details:', err);
    } finally {
      setViewLoading(false);
    }
  };

  // ==========================================
  // HANDLERS: DELETE STOCK RECORD
  // ==========================================
  const handleOpenDeleteStock = (record) => {
    if (!canDelete) return;
    setDeletingRecord(record);
    setIsDeleteOpen(true);
  };

  const handleDeleteStockConfirm = async (targetId = null, scope = 'party') => {
    const deleteId = targetId || deletingRecord?.id;
    if (!deleteId || deleting) return;

    setDeleting(true);
    try {
      const res = await fetch(`/api/stock-information/${deleteId}?scope=${encodeURIComponent(scope)}`, {
        method: 'DELETE',
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        showToast(data.message || 'Failed to delete stock record.', 'error');
        return;
      }

      showToast(data.message || 'Stock record deleted successfully.', 'success');
      setIsDeleteOpen(false);
      setDeletingRecord(null);
      await fetchStockRecords();
    } catch (err) {
      console.error('Error deleting stock record:', err);
      showToast('Network error while deleting stock record.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  // ==========================================
  // HANDLERS: DELETE INDIVIDUAL PURCHASE ENTRY
  // ==========================================
  const handleOpenDeletePurchaseEntry = (purchaseEntry) => {
    if (!canDelete) return;
    setDeletingPurchaseEntry(purchaseEntry);
    setIsDeleteEntryOpen(true);
  };

  const handleDeletePurchaseEntryConfirm = async () => {
    if (!deletingPurchaseEntry || deletingEntry) return;

    const deletedEntryId = deletingPurchaseEntry.id;
    setDeletingEntry(true);
    try {
      const res = await fetch(`/api/stock-information/${deletedEntryId}?scope=single`, {
        method: 'DELETE',
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        showToast(data.message || 'Failed to delete purchase entry.', 'error');
        return;
      }

      showToast(data.message || 'Purchase entry deleted successfully.', 'success');
      setIsDeleteEntryOpen(false);
      setDeletingPurchaseEntry(null);

      // Refresh main Stock Information table
      await fetchStockRecords();

      // Update or close the open View modal without touching other purchase entries
      if (activeStockRecord && Array.isArray(activeStockRecord.purchases)) {
        const remainingPurchases = activeStockRecord.purchases.filter((p) => p.id !== deletedEntryId);
        if (remainingPurchases.length === 0) {
          setIsViewOpen(false);
          setActiveStockRecord(null);
        } else {
          const nextFetchId = remainingPurchases[0].id;
          setViewLoading(true);
          try {
            const detailRes = await fetch(`/api/stock-information/${nextFetchId}`);
            const detailData = await detailRes.json();
            if (detailData.success && detailData.record) {
              setActiveStockRecord(detailData.record);
            }
          } catch (err) {
            console.error('Error refreshing stock details after entry delete:', err);
          } finally {
            setViewLoading(false);
          }
        }
      }
    } catch (err) {
      console.error('Error deleting purchase entry:', err);
      showToast('Network error while deleting purchase entry.', 'error');
    } finally {
      setDeletingEntry(false);
    }
  };

  const formTotalQty = useMemo(() => {
    return materialRows.reduce((sum, r) => sum + (parseInt(r.qty, 10) || 0), 0);
  }, [materialRows]);

  return (
    <div className="ps-management-container">
      {/* Toast Notification */}
      <ToastNotification notification={notification} onClose={() => setNotification(null)} />

      {/* STOCK INFORMATION SECTION */}
      <section className="ps-table-section ps-single-table-section" aria-labelledby="stock-info-heading">
        <div className="ps-section-top-block">
          {/* Header Title + Add Stock Button */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div className="ps-title-row">
              <div className="ps-icon-badge" style={{ background: '#eff6ff', color: '#2563eb' }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 3v18h18" />
                  <path d="M18 17V9" />
                  <path d="M13 17V5" />
                  <path d="M8 17v-3" />
                </svg>
              </div>
              <h2 id="stock-info-heading" className="ps-section-title">
                Stock Information
              </h2>
            </div>

            {canCreate && activeTab === 'purchased' && (
              <button
                type="button"
                className="btn-primary ps-action-btn"
                onClick={handleOpenAddStock}
                id="add-stock-btn"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                <span>Add Stock</span>
              </button>
            )}
          </div>

          {/* Sub-navigation tabs: Purchased & Issued */}
          <div
            role="tablist"
            aria-label="Stock Information Tabs"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 20,
              borderBottom: '1px solid #e2e8f0',
              marginTop: 2,
              marginBottom: 2,
            }}
          >
            <button
              type="button"
              role="tab"
              id="stock-tab-purchased"
              aria-selected={activeTab === 'purchased'}
              onClick={() => handleTabChange('purchased')}
              style={{
                background: 'transparent',
                border: 'none',
                borderBottom: activeTab === 'purchased' ? '2px solid #2563eb' : '2px solid transparent',
                padding: '0 2px 6px',
                fontSize: '0.88rem',
                fontWeight: activeTab === 'purchased' ? 600 : 500,
                color: activeTab === 'purchased' ? '#2563eb' : '#64748b',
                cursor: 'pointer',
                display: 'inline-block',
                transition: 'color 0.15s ease, border-color 0.15s ease',
              }}
            >
              {loading ? 'Purchased' : `Purchased (${records.length})`}
            </button>

            <button
              type="button"
              role="tab"
              id="stock-tab-issued"
              aria-selected={activeTab === 'issued'}
              onClick={() => handleTabChange('issued')}
              style={{
                background: 'transparent',
                border: 'none',
                borderBottom: activeTab === 'issued' ? '2px solid #2563eb' : '2px solid transparent',
                padding: '0 2px 6px',
                fontSize: '0.88rem',
                fontWeight: activeTab === 'issued' ? 600 : 500,
                color: activeTab === 'issued' ? '#2563eb' : '#64748b',
                cursor: 'pointer',
                display: 'inline-block',
                transition: 'color 0.15s ease, border-color 0.15s ease',
              }}
            >
              {issuedCount !== null ? `Issued (${issuedCount})` : 'Issued'}
            </button>
          </div>

          {/* Search Toolbar (Purchased) */}
          <div className="ps-toolbar-row saas-toolbar-card" style={{ display: activeTab === 'purchased' ? undefined : 'none' }}>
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
                placeholder="Search Stock Source, Material Name, Contact, Remarks..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search Stock Information"
                id="stock-info-search-input"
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
              Reset
            </button>
          </div>
        </div>

        {/* Main Stock Information Table Card */}
        <div
          className="ps-fixed-table-card ps-matrix-table-card"
          style={{ display: activeTab === 'purchased' ? undefined : 'none' }}
        >
          {loading ? (
            <div className="um-loading-state">
              <div className="spinner spinner-primary" style={{ width: 28, height: 28 }} />
              <span>Loading stock information...</span>
            </div>
          ) : filteredRecords.length === 0 ? (
            <div className="um-empty-state">
              <div className="um-empty-icon-wrap" style={{ background: '#eff6ff', color: '#2563eb' }}>
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
                  <path d="m3.3 7 8.7 5 8.7-5" />
                  <path d="M12 22V12" />
                </svg>
              </div>
              <h3 className="um-empty-title">
                {search ? 'No stock records match your search' : 'No stock records added yet'}
              </h3>
              <p className="um-empty-desc">
                {search
                  ? `No purchased stock entries found matching "${search}".`
                  : 'Start recording your purchased centering materials by clicking the "Add Stock" button above.'}
              </p>
              {!search && canCreate && (
                <button type="button" className="btn-primary" onClick={handleOpenAddStock}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                  <span>Add First Stock</span>
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="ps-table-scroll-container">
                <table className="um-table" id="stock-information-table" style={{ borderCollapse: 'separate', borderSpacing: 0 }}>
                  <thead>
                    <tr>
                      <th
                        style={{
                          width: 56,
                          minWidth: 56,
                          textAlign: 'center',
                          position: 'sticky',
                          left: 0,
                          zIndex: 20,
                          background: '#f8fafc',
                          borderRight: '1px solid #e2e8f0',
                        }}
                      >
                        S.No
                      </th>
                      <th
                        style={{
                          minWidth: 190,
                          position: 'sticky',
                          left: 56,
                          zIndex: 20,
                          background: '#f8fafc',
                          borderRight: '1px solid #cbd5e1',
                        }}
                      >
                        Party Name
                      </th>
                      {displayColumnsMaterials.map((mat) => (
                        <th
                          key={mat.id}
                          style={{
                            minWidth: 74,
                            textAlign: 'center',
                            whiteSpace: 'nowrap',
                            borderRight: '1px solid #e2e8f0',
                          }}
                        >
                          {mat.material_name}
                        </th>
                      ))}
                      <th
                        style={{
                          minWidth: 120,
                          textAlign: 'center',
                          whiteSpace: 'nowrap',
                          borderRight: '1px solid #e2e8f0',
                          background: '#f1f5f9',
                        }}
                      >
                        Material Count
                      </th>
                      <th style={{ minWidth: 130, borderRight: '1px solid #e2e8f0' }}>Contact</th>
                      <th style={{ minWidth: 120, textAlign: 'right', borderRight: '1px solid #e2e8f0' }}>Advance Paid</th>
                      <th style={{ minWidth: 180, borderRight: '1px solid #e2e8f0' }}>Remarks</th>
                      <th style={{ width: 84, minWidth: 84, textAlign: 'center' }}>Action</th>
                    </tr>
                  </thead>

                  <tbody>
                    {paginatedRecords.map((rec, idx) => {
                      const serialNo = (safeCurrentPage - 1) * pageSize + idx + 1;
                      const qMap = rec.quantitiesByMaterialId || {};
                      const rowMaterialCount = rec.total_qty !== undefined
                        ? Number(rec.total_qty) || 0
                        : Object.values(qMap).reduce((s, v) => s + (Number(v) || 0), 0);

                      return (
                        <tr
                          key={rec.id}
                          className="ps-table-row"
                          id={`stock-row-${rec.id}`}
                          onClick={() => handleOpenViewStock(rec)}
                          style={{ cursor: 'pointer' }}
                          title="Click to view full purchased stock breakdown"
                        >
                          {/* S.No */}
                          <td
                            style={{
                              textAlign: 'center',
                              color: '#64748b',
                              fontWeight: 600,
                              position: 'sticky',
                              left: 0,
                              zIndex: 5,
                              background: '#ffffff',
                              borderRight: '1px solid #e2e8f0',
                            }}
                          >
                            {serialNo}
                          </td>

                          {/* Party Name */}
                          <td
                            style={{
                              fontWeight: 600,
                              color: '#0f172a',
                              position: 'sticky',
                              left: 56,
                              zIndex: 5,
                              background: '#ffffff',
                              borderRight: '1px solid #cbd5e1',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span>{getPartyDisplayName(rec)}</span>
                              {rec.entries_count > 1 && (
                                <span
                                  style={{
                                    fontSize: '0.68rem',
                                    fontWeight: 600,
                                    color: '#2563eb',
                                    background: '#eff6ff',
                                    border: '1px solid #bfdbfe',
                                    borderRadius: 999,
                                    padding: '1px 6px',
                                  }}
                                  title={`Aggregated from ${rec.entries_count} purchase records`}
                                >
                                  {rec.entries_count} entries
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Dynamic Material Quantities (displays 0 if not purchased) */}
                          {displayColumnsMaterials.map((mat) => {
                            const qty = Number(qMap[mat.id]) || 0;
                            return (
                              <td
                                key={mat.id}
                                style={{
                                  textAlign: 'center',
                                  fontWeight: qty > 0 ? 700 : 400,
                                  color: qty > 0 ? '#1e293b' : '#94a3b8',
                                  fontFamily: 'monospace, var(--font-sans)',
                                  borderRight: '1px solid #f1f5f9',
                                }}
                              >
                                {qty}
                              </td>
                            );
                          })}

                          {/* Row Material Count */}
                          <td
                            style={{
                              textAlign: 'center',
                              fontWeight: 700,
                              color: '#0369a1',
                              background: '#f8fafc',
                              fontFamily: 'monospace, var(--font-sans)',
                              borderRight: '1px solid #e2e8f0',
                            }}
                          >
                            {rowMaterialCount}
                          </td>

                          {/* Contact */}
                          <td style={{ whiteSpace: 'nowrap', color: '#475569', borderRight: '1px solid #f1f5f9' }}>
                            {rec.contact || <span className="text-muted">—</span>}
                          </td>

                          {/* Advance Paid */}
                          <td
                            style={{
                              textAlign: 'right',
                              fontWeight: rec.advance_paid > 0 ? 600 : 400,
                              color: rec.advance_paid > 0 ? '#059669' : '#94a3b8',
                              fontFamily: 'monospace, var(--font-sans)',
                              whiteSpace: 'nowrap',
                              borderRight: '1px solid #f1f5f9',
                            }}
                          >
                            {rec.advance_paid > 0 ? formatCurrency(rec.advance_paid) : '—'}
                          </td>

                          {/* Remarks */}
                          <td style={{ color: '#64748b', maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', borderRight: '1px solid #f1f5f9' }}>
                            {rec.remarks || <span className="text-muted">—</span>}
                          </td>

                          {/* Action: Trash / Delete */}
                          <td
                            style={{ textAlign: 'center' }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="um-actions-cell" style={{ justifyContent: 'center' }}>
                              {canDelete && (
                                <button
                                  type="button"
                                  className="um-action-btn delete-btn"
                                  title={`Delete stock records for ${getPartyDisplayName(rec)}`}
                                  aria-label={`Delete stock records for ${getPartyDisplayName(rec)}`}
                                  id={`delete-stock-${rec.id}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenDeleteStock(rec);
                                  }}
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
                      );
                    })}
                  </tbody>

                  {/* Total Stock Quantity Footer Row */}
                  <tfoot>
                    <tr
                      style={{
                        position: 'sticky',
                        bottom: 0,
                        zIndex: 15,
                        background: '#eff6ff',
                      }}
                    >
                      <td
                        style={{
                          position: 'sticky',
                          left: 0,
                          zIndex: 25,
                          background: '#eff6ff',
                          borderTop: '2px solid #93c5fd',
                          borderRight: '1px solid #bfdbfe',
                          padding: '8px 10px',
                        }}
                      />
                      <td
                        style={{
                          position: 'sticky',
                          left: 56,
                          zIndex: 25,
                          background: '#eff6ff',
                          borderTop: '2px solid #93c5fd',
                          borderRight: '1px solid #93c5fd',
                          padding: '8px 10px',
                          fontWeight: 700,
                          color: '#1e3a8a',
                          fontSize: '0.84rem',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        Total Stock Quantity
                      </td>
                      {displayColumnsMaterials.map((mat) => {
                        const totalVal = totalByMaterialId[mat.id] || 0;
                        return (
                          <td
                            key={mat.id}
                            style={{
                              textAlign: 'center',
                              padding: '8px 10px',
                              fontWeight: 800,
                              color: totalVal > 0 ? '#1d4ed8' : '#94a3b8',
                              fontFamily: 'monospace, var(--font-sans)',
                              fontSize: '0.85rem',
                              background: '#eff6ff',
                              borderTop: '2px solid #93c5fd',
                              borderRight: '1px solid #dbeafe',
                            }}
                          >
                            {totalVal}
                          </td>
                        );
                      })}
                      <td
                        style={{
                          textAlign: 'center',
                          padding: '8px 10px',
                          fontWeight: 800,
                          color: '#1e3a8a',
                          fontFamily: 'monospace, var(--font-sans)',
                          fontSize: '0.88rem',
                          background: '#dbeafe',
                          borderTop: '2px solid #93c5fd',
                          borderRight: '1px solid #93c5fd',
                        }}
                      >
                        {grandTotalMaterialCount}
                      </td>
                      <td
                        style={{
                          background: '#eff6ff',
                          borderTop: '2px solid #93c5fd',
                          borderRight: '1px solid #dbeafe',
                        }}
                      />
                      <td
                        style={{
                          background: '#eff6ff',
                          borderTop: '2px solid #93c5fd',
                          borderRight: '1px solid #dbeafe',
                        }}
                      />
                      <td
                        style={{
                          background: '#eff6ff',
                          borderTop: '2px solid #93c5fd',
                          borderRight: '1px solid #dbeafe',
                        }}
                      />
                      <td
                        style={{
                          background: '#eff6ff',
                          borderTop: '2px solid #93c5fd',
                        }}
                      />
                    </tr>
                  </tfoot>
                </table>
              </div>

              <TablePaginationBar
                totalItems={filteredRecords.length}
                currentPage={safeCurrentPage}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
                onPageSizeChange={setPageSize}
                itemLabel={filteredRecords.length === 1 ? 'party' : 'parties'}
              />
            </>
          )}
        </div>

        {/* Issued Tab: Site-Wise Material Stock Table (mounted once for live tab count & zero re-fetch on switch) */}
        <div className={`ps-issued-tab-panel ${activeTab === 'issued' ? '' : 'is-hidden'}`}>
          <SiteWiseMaterialStock
            embedded={true}
            onNotify={showToast}
            onCountChange={setIssuedCount}
            externalMaterials={tableMaterials}
          />
        </div>
      </section>

      {/* ========================================== */}
      {/* MODAL: ADD / EDIT STOCK                    */}
      {/* ========================================== */}
      {isAddOpen && (
        <div
          className="um-modal-backdrop"
          style={editingPurchaseId ? { zIndex: 1080 } : undefined}
          onClick={() => {
            if (!submitting) {
              setIsAddOpen(false);
              setEditingPurchaseId(null);
            }
          }}
        >
          <div
            className="um-modal-dialog modal-challan"
            style={{ maxWidth: '880px' }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-stock-modal-title"
          >
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon" style={{ background: '#eff6ff', color: '#2563eb' }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
                    <path d="m3.3 7 8.7 5 8.7-5" />
                    <path d="M12 22V12" />
                  </svg>
                </div>
                <div>
                  <h3 id="add-stock-modal-title" className="um-modal-title">
                    {editingPurchaseId ? 'Edit Purchase Entry' : 'Add Stock'}
                  </h3>
                  <p className="um-modal-subtitle">
                    {editingPurchaseId
                      ? 'Update party details, materials, and purchased quantities for this entry'
                      : 'Enter stock source details and purchased material quantities'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => {
                  if (!submitting) {
                    setIsAddOpen(false);
                    setEditingPurchaseId(null);
                  }
                }}
                disabled={submitting}
                aria-label="Close dialog"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleSaveStock} noValidate>
              <div className="um-modal-body" style={{ padding: '18px 22px', gap: 16 }}>
                {/* Row 1: Vendor Name (Searchable Combobox supporting Vendors + Custom text) & Contact */}
                <div className="um-form-grid-2" style={{ gap: 14 }}>
                  <div className="um-form-group combobox-container" ref={partyComboboxRef} style={{ position: 'relative' }}>
                    <label className="um-form-label" htmlFor="stock-party-name-input">
                      Vendor Name
                      <span className="required-badge">* Required</span>
                      {vendorsLoading && (
                        <span style={{ fontSize: '0.74rem', color: '#0284c7', marginLeft: 8, fontWeight: 500, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <span className="spinner spinner-primary" style={{ width: 11, height: 11, borderWidth: 1.5 }} />
                          Loading vendors...
                        </span>
                      )}
                    </label>

                    <div style={{ position: 'relative', width: '100%', display: 'flex', alignItems: 'center' }}>
                      <input
                        id="stock-party-name-input"
                        type="text"
                        role="combobox"
                        aria-autocomplete="list"
                        aria-expanded={partyComboboxOpen}
                        aria-haspopup="listbox"
                        autoComplete="off"
                        className={`um-form-input no-icon ${formErrors.party_name ? 'has-error' : ''}`}
                        style={{
                          paddingRight: form.party_name ? '60px' : '36px',
                        }}
                        placeholder="Select vendor or type custom vendor name..."
                        value={form.party_name}
                        onChange={(e) => {
                          setForm((prev) => ({ ...prev, party_id: '', party_name: e.target.value }));
                          setPartyComboboxOpen(true);
                          setPartyHighlightedIndex(-1);
                          if (formErrors.party_name) {
                            setFormErrors((prev) => ({ ...prev, party_name: null }));
                          }
                        }}
                        onFocus={() => {
                          setPartyComboboxOpen(true);
                          setPartyHighlightedIndex(-1);
                        }}
                        onBlur={() => {
                          setTimeout(() => {
                            setPartyComboboxOpen(false);
                          }, 180);
                        }}
                        onKeyDown={handlePartyNameKeyDown}
                        maxLength={100}
                        required
                      />

                      <div style={{ position: 'absolute', right: '8px', display: 'flex', alignItems: 'center', gap: '2px' }}>
                        {form.party_name && (
                          <button
                            type="button"
                            className="combobox-clear-btn"
                            title="Clear Vendor Name"
                            aria-label="Clear Vendor Name"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setForm((prev) => ({ ...prev, party_id: '', party_name: '', contact: '' }));
                              setPartyComboboxOpen(true);
                              setPartyHighlightedIndex(-1);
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
                          title={partyComboboxOpen ? 'Close vendor list' : 'Open vendor list'}
                          aria-label={partyComboboxOpen ? 'Close vendor list' : 'Open vendor list'}
                          tabIndex={-1}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setPartyComboboxOpen((prev) => !prev);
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
                              transform: partyComboboxOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                              transition: 'transform 0.15s ease',
                            }}
                          >
                            <polyline points="6 9 12 15 18 9" />
                          </svg>
                        </button>
                      </div>
                    </div>

                    {/* Vendor Dropdown Options */}
                    {partyComboboxOpen && (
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
                          maxHeight: '210px',
                          overflowY: 'auto',
                          padding: '4px 0',
                        }}
                      >
                        {filteredVendors.length > 0 ? (
                          filteredVendors.map((vendor, idx) => {
                            const vName = (vendor.party_name || '').trim();
                            const isSelected = form.party_id
                              ? String(form.party_id) === String(vendor.id)
                              : form.party_name?.trim().toLowerCase() === vName.toLowerCase();
                            const isHighlighted = idx === partyHighlightedIndex;
                            const isDuplicateName = (vendorNameCounts.get(vName.toLowerCase()) || 0) > 1;
                            const subLabel = isDuplicateName
                              ? [vendor.place, vendor.mobile].filter(Boolean).join(' • ')
                              : '';
                            return (
                              <div
                                key={vendor.id}
                                role="option"
                                aria-selected={isSelected}
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  handleSelectVendor(vendor);
                                }}
                                onMouseEnter={() => setPartyHighlightedIndex(idx)}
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
                                }}
                              >
                                <span>
                                  {vName}
                                  {subLabel ? (
                                    <span style={{ color: '#64748b', fontSize: '0.78rem', fontWeight: 400, marginLeft: 6 }}>
                                      ({subLabel})
                                    </span>
                                  ) : null}
                                </span>
                                {isSelected && (
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                    <polyline points="20 6 9 17 4 12" />
                                  </svg>
                                )}
                              </div>
                            );
                          })
                        ) : (
                          <div style={{ padding: '10px 14px', color: '#64748b', fontSize: '0.83rem' }}>
                            {vendorsLoading ? (
                              'Loading vendors...'
                            ) : form.party_name?.trim() ? (
                              <span>
                                Custom party name <strong>&ldquo;{form.party_name.trim()}&rdquo;</strong> will be used.
                              </span>
                            ) : (
                              'No vendors found. You can type a custom party name.'
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {formErrors.party_name && (
                      <span className="um-input-error">{formErrors.party_name}</span>
                    )}
                  </div>

                  {/* Contact */}
                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="stock-contact-input">
                      Contact
                      <span className="optional-badge">Optional</span>
                    </label>
                    <input
                      id="stock-contact-input"
                      type="text"
                      className="um-form-input no-icon"
                      placeholder="Phone number or contact details"
                      value={form.contact}
                      onChange={(e) => setForm((prev) => ({ ...prev, contact: e.target.value }))}
                      maxLength={100}
                    />
                  </div>
                </div>

                {/* Add Stock Materials Table Section */}
                <div className="quotation-items-container" style={{ marginTop: 4 }}>
                  <div className="quotation-items-header">
                    <div className="quotation-items-title">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <polygon points="12 2 2 7 12 12 22 7 12 2" />
                        <polyline points="2 17 12 22 22 17" />
                        <polyline points="2 12 12 17 22 12" />
                      </svg>
                      <span>Add Stock Materials ({materialRows.length})</span>
                    </div>
                  </div>

                  {formErrors.items && (
                    <div style={{ padding: '8px 14px', background: '#fef2f2', borderBottom: '1px solid #fecaca', color: '#b91c1c', fontSize: '0.82rem', fontWeight: 500 }}>
                      {formErrors.items}
                    </div>
                  )}

                  <div className="quotation-items-table-wrap" style={{ minHeight: '120px', maxHeight: '320px' }}>
                    <table className="quotation-items-table" style={{ width: '100%', minWidth: '520px', borderCollapse: 'collapse' }}>
                      <thead>
                        <tr>
                          <th style={{ width: 64, textAlign: 'center' }}>S.No</th>
                          <th style={{ minWidth: 260 }}>Material *</th>
                          <th style={{ width: 140, textAlign: 'center' }}>Qty *</th>
                          <th style={{ width: 80, textAlign: 'center' }}>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {materialRows.map((row, idx) => (
                          <tr key={row.id}>
                            <td style={{ textAlign: 'center', color: '#64748b', fontWeight: 600 }}>
                              {idx + 1}
                            </td>
                            <td>
                              <TableMaterialCombobox
                                value={row.material_id}
                                materialName={row.material_name}
                                materials={getAvailableMaterialsForRow(idx)}
                                materialsLoading={materialsLoading}
                                onChange={(newMatId) => handleMaterialRowChange(idx, 'material_id', newMatId)}
                                placeholder="Search & select material..."
                              />
                            </td>
                            <td>
                              <input
                                type="number"
                                step="1"
                                min="0"
                                className="quotation-table-input"
                                style={{ textAlign: 'center', fontWeight: 600 }}
                                placeholder=""
                                value={row.qty}
                                onChange={(e) => handleMaterialRowChange(idx, 'qty', e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === '-' || e.key === 'e' || e.key === 'E' || e.key === '+') {
                                    e.preventDefault();
                                  }
                                }}
                                required
                              />
                            </td>
                            <td style={{ textAlign: 'center' }}>
                              <button
                                type="button"
                                className="btn-remove-row"
                                onClick={() => handleRemoveMaterialRow(idx)}
                                title={materialRows.length > 1 ? 'Remove material row' : 'Clear row'}
                                aria-label="Remove material row"
                              >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <polyline points="3 6 5 6 21 6" />
                                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                                </svg>
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Below the table: Add Material button + Total Quantity summary */}
                  <div className="quotation-totals-footer" style={{ padding: '10px 16px' }}>
                    <button
                      type="button"
                      className="btn-add-item-row"
                      onClick={handleAddMaterialRow}
                      id="add-stock-material-row-btn"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <line x1="12" y1="5" x2="12" y2="19" />
                        <line x1="5" y1="12" x2="19" y2="12" />
                      </svg>
                      <span>Add Material</span>
                    </button>

                    <div className="quotation-total-display" style={{ fontSize: '0.86rem' }}>
                      <span>Total Quantity:</span>
                      <span className="quotation-total-val" style={{ fontSize: '1.05rem' }}>
                        {formTotalQty}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Row 2: Advance Paid & Remarks */}
                <div className="um-form-grid-2" style={{ gap: 14 }}>
                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="stock-advance-paid-input">
                      Advance Paid (₹)
                      <span className="optional-badge">Optional</span>
                    </label>
                    <input
                      id="stock-advance-paid-input"
                      type="text"
                      inputMode="decimal"
                      className={`um-form-input no-icon ${formErrors.advance_paid ? 'has-error' : ''}`}
                      placeholder="0.00"
                      value={form.advance_paid}
                      onChange={(e) => {
                        const clean = sanitizeDecimal(e.target.value);
                        setForm((prev) => ({ ...prev, advance_paid: clean }));
                        if (formErrors.advance_paid) {
                          setFormErrors((prev) => ({ ...prev, advance_paid: null }));
                        }
                      }}
                    />
                    {formErrors.advance_paid && (
                      <span className="um-input-error">{formErrors.advance_paid}</span>
                    )}
                  </div>

                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="stock-remarks-input">
                      Remarks
                      <span className="optional-badge">Optional</span>
                    </label>
                    <input
                      id="stock-remarks-input"
                      type="text"
                      className="um-form-input no-icon"
                      placeholder="Optional notes or purchase reference..."
                      value={form.remarks}
                      onChange={(e) => setForm((prev) => ({ ...prev, remarks: e.target.value }))}
                    />
                  </div>
                </div>
              </div>

              <div className="um-modal-footer">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    setIsAddOpen(false);
                    setEditingPurchaseId(null);
                  }}
                  disabled={submitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={submitting}
                  id="save-stock-btn"
                >
                  {submitting ? (
                    <>
                      <span className="spinner" style={{ width: 15, height: 15, borderWidth: 2, marginRight: 6 }} />
                      <span>{editingPurchaseId ? 'Updating...' : 'Saving...'}</span>
                    </>
                  ) : (
                    <span>{editingPurchaseId ? 'Update' : 'Save'}</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================== */}
      {/* MODAL: VIEW INDIVIDUAL STOCK DETAILS       */}
      {/* ========================================== */}
      {isViewOpen && activeStockRecord && (
        <div
          className="um-modal-backdrop"
          onClick={() => setIsViewOpen(false)}
        >
          <div
            className="um-modal-dialog modal-challan"
            style={{ maxWidth: '720px' }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="view-stock-modal-title"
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
                  <h3 id="view-stock-modal-title" className="um-modal-title">
                    {getPartyDisplayName(activeStockRecord)}
                  </h3>
                  <p className="um-modal-subtitle">
                    Purchased stock breakdown and material quantities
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

            <div className="um-modal-body" style={{ padding: '18px 22px', gap: 14 }}>
              {viewLoading ? (
                <div className="um-loading-state" style={{ minHeight: 150 }}>
                  <div className="spinner spinner-primary" style={{ width: 26, height: 26 }} />
                  <span>Loading stock details...</span>
                </div>
              ) : (
                <>
                  <div className="challan-view-grid">
                    <div className="challan-view-item">
                      <span className="challan-view-label">Stock Source (Party Name)</span>
                      <span className="challan-view-val" style={{ fontWeight: 700 }}>
                        {getPartyDisplayName(activeStockRecord)}
                      </span>
                    </div>

                    <div className="challan-view-item">
                      <span className="challan-view-label">Contact</span>
                      <span className="challan-view-val">
                        {activeStockRecord.contact || '—'}
                      </span>
                    </div>

                    <div className="challan-view-item">
                      <span className="challan-view-label">Advance Paid</span>
                      <span className="challan-view-val" style={{ color: activeStockRecord.advance_paid > 0 ? '#059669' : '#64748b', fontWeight: 700 }}>
                        {formatCurrency(activeStockRecord.advance_paid || 0)}
                      </span>
                    </div>
                  </div>

                  {activeStockRecord.remarks && (
                    <div style={{ background: '#f8fafc', padding: '10px 14px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: '0.85rem' }}>
                      <span style={{ fontWeight: 600, color: '#475569', display: 'block', marginBottom: 2 }}>Remarks:</span>
                      <span style={{ color: '#1e293b' }}>{activeStockRecord.remarks}</span>
                    </div>
                  )}

                  <div className="quotation-items-container" style={{ margin: '4px 0' }}>
                    <div className="quotation-items-header">
                      <div className="quotation-items-title">
                        <span>Aggregated Material Quantities ({activeStockRecord.materials?.length || 0})</span>
                      </div>
                    </div>
                    <div className="quotation-items-table-wrap" style={{ maxHeight: '240px' }}>
                      <table className="quotation-items-table" style={{ minWidth: '100%' }}>
                        <thead>
                          <tr>
                            <th style={{ width: 50, textAlign: 'center' }}>#</th>
                            <th>Material Name</th>
                            <th style={{ width: 120, textAlign: 'center' }}>Total Qty</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(activeStockRecord.materials || []).map((m, idx) => (
                            <tr key={m.material_id || idx}>
                              <td style={{ textAlign: 'center', color: '#64748b' }}>{idx + 1}</td>
                              <td style={{ fontWeight: 600 }}>{m.material_name}</td>
                              <td style={{ textAlign: 'center', fontWeight: 700, color: '#1d4ed8' }}>{m.qty}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr style={{ background: '#f8fafc', fontWeight: 700, borderTop: '2px solid #e2e8f0' }}>
                            <td colSpan={2} style={{ textAlign: 'right', padding: '8px 14px', color: '#475569' }}>
                              Total Purchased Quantity:
                            </td>
                            <td style={{ textAlign: 'center', padding: '8px 10px', color: '#1d4ed8', fontFamily: 'monospace', fontSize: '0.95rem' }}>
                              {(activeStockRecord.materials || []).reduce((sum, m) => sum + (Number(m.qty) || 0), 0)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>

                  {Array.isArray(activeStockRecord.purchases) && activeStockRecord.purchases.length > 0 && (
                    <div className="quotation-items-container" style={{ margin: '4px 0' }}>
                      <div className="quotation-items-header">
                        <div className="quotation-items-title">
                          <span>Individual Purchase Entries ({activeStockRecord.purchases.length})</span>
                        </div>
                      </div>
                      <div className="quotation-items-table-wrap" style={{ maxHeight: '220px' }}>
                        <table className="quotation-items-table" style={{ minWidth: '100%' }}>
                          <thead>
                            <tr>
                              <th style={{ width: 50, textAlign: 'center' }}>#</th>
                              <th>Materials</th>
                              <th style={{ width: 100, textAlign: 'right' }}>Advance</th>
                              <th style={{ width: 90, textAlign: 'center' }}>Total Qty</th>
                              <th style={{ width: 104, textAlign: 'center' }}>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {activeStockRecord.purchases.map((p, idx) => (
                              <tr key={p.id || idx}>
                                <td style={{ textAlign: 'center', color: '#64748b' }}>{idx + 1}</td>
                                <td style={{ fontSize: '0.82rem', color: '#1e293b' }}>
                                  {(p.materials || []).map((m) => `${m.material_name}: ${m.qty}`).join(', ') || '—'}
                                </td>
                                <td style={{ textAlign: 'right', fontSize: '0.82rem', color: p.advance_paid > 0 ? '#059669' : '#94a3b8' }}>
                                  {p.advance_paid > 0 ? formatCurrency(p.advance_paid) : '—'}
                                </td>
                                <td style={{ textAlign: 'center', fontWeight: 700, color: '#0369a1' }}>{p.total_qty}</td>
                                <td style={{ textAlign: 'center' }}>
                                  <div className="um-actions-cell" style={{ justifyContent: 'center', gap: 6 }}>
                                    {canEdit && (
                                      <button
                                        type="button"
                                        className="um-action-btn edit-btn"
                                        title="Edit this purchase entry"
                                        aria-label={`Edit purchase entry #${idx + 1}`}
                                        id={`edit-purchase-entry-${p.id}`}
                                        onClick={() => handleOpenEditPurchaseEntry(p)}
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
                                        title="Delete this purchase entry"
                                        aria-label={`Delete purchase entry #${idx + 1}`}
                                        id={`delete-purchase-entry-${p.id}`}
                                        onClick={() => handleOpenDeletePurchaseEntry(p)}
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
                  )}
                </>
              )}
            </div>

            <div className="um-modal-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setIsViewOpen(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================== */}
      {/* MODAL: DELETE STOCK CONFIRMATION           */}
      {/* ========================================== */}
      {isDeleteOpen && deletingRecord && (
        <div
          className="um-modal-backdrop"
          onClick={() => !deleting && setIsDeleteOpen(false)}
        >
          <div
            className="um-modal-dialog modal-danger"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-stock-modal-title"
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
                  <h3 id="delete-stock-modal-title" className="um-modal-title">
                    Delete Stock Record
                  </h3>
                  <p className="um-modal-subtitle">Permanent deletion confirmation</p>
                </div>
              </div>

              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => !deleting && setIsDeleteOpen(false)}
                aria-label="Close dialog"
                disabled={deleting}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <div className="um-modal-body">
              <p style={{ fontSize: '0.92rem', color: 'var(--slate-700)', lineHeight: 1.5, marginBottom: 12 }}>
                Are you sure you want to delete the purchased stock record{deletingRecord.entries_count > 1 ? `s (${deletingRecord.entries_count} entries)` : ''} for{' '}
                <strong>&quot;{getPartyDisplayName(deletingRecord)}&quot;</strong> (Total Material Count:{' '}
                <strong>{deletingRecord.total_qty || 0}</strong>)?
              </p>

              {Array.isArray(deletingRecord.purchases) && deletingRecord.purchases.length > 1 && (
                <div style={{ marginBottom: 12, border: '1px solid #e2e8f0', borderRadius: 8, maxHeight: 170, overflowY: 'auto' }}>
                  <div style={{ padding: '6px 12px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', fontSize: '0.78rem', fontWeight: 700, color: '#475569' }}>
                    Or delete an individual entry:
                  </div>
                  {deletingRecord.purchases.map((p, idx) => (
                    <div
                      key={p.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '8px 12px',
                        borderBottom: idx < deletingRecord.purchases.length - 1 ? '1px solid #f1f5f9' : 'none',
                        fontSize: '0.8rem',
                      }}
                    >
                      <div style={{ color: '#334155' }}>
                        <strong>#{idx + 1}</strong> — Qty: <strong>{p.total_qty}</strong>
                        {p.materials?.length > 0 && (
                          <span style={{ color: '#64748b', marginLeft: 6 }}>
                            ({p.materials.map((m) => `${m.material_name}: ${m.qty}`).join(', ')})
                          </span>
                        )}
                      </div>
                      {canDelete && (
                        <button
                          type="button"
                          className="um-action-btn delete-btn"
                          disabled={deleting}
                          title="Delete only this entry"
                          onClick={() => handleDeleteStockConfirm(p.id, 'single')}
                        >
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="3 6 5 6 21 6" />
                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                          </svg>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <p style={{ fontSize: '0.84rem', color: 'var(--rose-600)', background: 'var(--rose-50)', padding: '10px 14px', borderRadius: 8, border: '1px solid var(--rose-200)' }}>
                <strong>Warning:</strong> Deleting {deletingRecord.entries_count > 1 ? 'all entries for this party' : 'this stock record'} will permanently remove the associated records from the database.
              </p>
            </div>

            <div className="um-modal-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setIsDeleteOpen(false)}
                disabled={deleting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-danger-outline"
                style={{ background: 'var(--rose-600)', color: '#ffffff', borderColor: 'var(--rose-600)' }}
                onClick={() => handleDeleteStockConfirm(deletingRecord.id, 'party')}
                disabled={deleting}
                id="confirm-delete-stock-btn"
              >
                {deleting ? (
                  <>
                    <div className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <span>{deletingRecord.entries_count > 1 ? 'Delete All for Party' : 'Delete Stock'}</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================== */}
      {/* MODAL: DELETE INDIVIDUAL PURCHASE ENTRY    */}
      {/* ========================================== */}
      {isDeleteEntryOpen && deletingPurchaseEntry && (
        <div
          className="um-modal-backdrop"
          style={{ zIndex: 1100 }}
          onClick={() => !deletingEntry && setIsDeleteEntryOpen(false)}
        >
          <div
            className="um-modal-dialog modal-danger"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-purchase-entry-modal-title"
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
                  <h3 id="delete-purchase-entry-modal-title" className="um-modal-title">
                    Delete Purchase Entry
                  </h3>
                  <p className="um-modal-subtitle">Confirm single entry removal</p>
                </div>
              </div>

              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => !deletingEntry && setIsDeleteEntryOpen(false)}
                aria-label="Close dialog"
                disabled={deletingEntry}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <div className="um-modal-body">
              <p style={{ fontSize: '0.94rem', color: 'var(--slate-800)', fontWeight: 500, lineHeight: 1.5, marginBottom: 12 }}>
                Are you sure you want to delete this purchase entry?
              </p>
              <div style={{ background: '#f8fafc', padding: '10px 14px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: '0.82rem', color: '#334155', marginBottom: 12 }}>
                <div><strong>Party:</strong> {getPartyDisplayName(deletingPurchaseEntry)}</div>
                <div><strong>Total Qty:</strong> {deletingPurchaseEntry.total_qty || 0}</div>
                {deletingPurchaseEntry.materials?.length > 0 && (
                  <div style={{ marginTop: 4 }}>
                    <strong>Materials:</strong> {deletingPurchaseEntry.materials.map((m) => `${m.material_name}: ${m.qty}`).join(', ')}
                  </div>
                )}
              </div>
              <p style={{ fontSize: '0.83rem', color: 'var(--rose-600)', background: 'var(--rose-50)', padding: '10px 14px', borderRadius: 8, border: '1px solid var(--rose-200)' }}>
                <strong>Note:</strong> Only this purchase entry and its material records will be deleted. Other entries for the same party will remain untouched.
              </p>
            </div>

            <div className="um-modal-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setIsDeleteEntryOpen(false)}
                disabled={deletingEntry}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-danger-outline"
                style={{ background: 'var(--rose-600)', color: '#ffffff', borderColor: 'var(--rose-600)' }}
                onClick={handleDeletePurchaseEntryConfirm}
                disabled={deletingEntry}
                id="confirm-delete-purchase-entry-btn"
              >
                {deletingEntry ? (
                  <>
                    <div className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <span>Delete Entry</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
