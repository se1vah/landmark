'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import ToastNotification from '@/components/ToastNotification';
import { calculateExcessQty as calcExcessQty } from '@/lib/returnItems';
import {
  formatDisplayDateTime,
  getCurrentLocalDateTime,
  toDateTimeLocalValue,
  toMySqlDateTime,
} from '@/lib/dateTime';
import { parseOptionalChallanNumber } from '@/lib/challans';
import { usePermissions } from '@/components/PermissionContext';
import TablePaginationBar from '@/components/TablePaginationBar';

function getItemExcessQty(it) {
  if (it.excess_qty !== undefined && it.excess_qty !== null && String(it.excess_qty).trim() !== '') {
    return Math.max(0, parseInt(it.excess_qty, 10) || 0);
  }
  const retQty = parseInt(it.return_qty !== undefined ? it.return_qty : it.qty, 10) || 0;
  return calcExcessQty(retQty, it.taken_qty);
}

function buildReturnPayloadItems(itemsList) {
  return (itemsList || [])
    .filter((it) => (parseInt(it.return_qty !== undefined ? it.return_qty : it.qty, 10) || 0) > 0)
    .map((it) => {
      const retQty = parseInt(it.return_qty !== undefined ? it.return_qty : it.qty, 10) || 0;
      return {
        material_id: Number(it.material_id),
        qty: retQty,
        return_qty: retQty,
        scrap_qty: parseInt(it.scrap_qty || 0, 10) || 0,
        excess_qty: getItemExcessQty(it),
        remarks: it.remarks ? it.remarks.trim() : null,
      };
    });
}

// ==========================================
// HELPER COMPONENT: AUTO-RESIZE TEXTAREA FOR REMARKS
// Automatically expands height based on multiline content
// ==========================================
function AutoResizeTextarea({
  value,
  onChange,
  placeholder,
  className = "quotation-table-input",
  minHeight = 36,
  maxHeight = 180,
  style = {},
  ...props
}) {
  const textareaRef = useRef(null);

  const adjustHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(Math.max(el.scrollHeight, minHeight), maxHeight);
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > maxHeight ? 'auto' : 'hidden';
  }, [minHeight, maxHeight]);

  useEffect(() => {
    adjustHeight();
  }, [value, adjustHeight]);

  return (
    <textarea
      ref={textareaRef}
      rows={1}
      value={value || ''}
      onChange={(e) => {
        onChange(e);
        adjustHeight();
      }}
      placeholder={placeholder}
      className={className}
      style={{
        width: '100%',
        minHeight: `${minHeight}px`,
        resize: 'none',
        lineHeight: 1.45,
        padding: '7px 10px',
        boxSizing: 'border-box',
        verticalAlign: 'middle',
        transition: 'height 0.1s ease',
        ...style,
      }}
      {...props}
    />
  );
}

// ==========================================
// HELPER COMPONENT: SEARCHABLE MATERIAL COMBOBOX
// Allows searching materials by typing within table rows
// Uses React Portal to escape table boundaries and avoid clipping
// ==========================================
function TableMaterialCombobox({
  value,
  materialName,
  materials = [],
  materialsLoading = false,
  onChange,
  placeholder = "Search material...",
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [coords, setCoords] = useState(null);
  const [mounted, setMounted] = useState(false);
  const containerRef = useRef(null);
  const dropdownRef = useRef(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const updatePosition = useCallback(() => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();

    // If container is scrolled out of viewport, close dropdown
    if (rect.bottom < 0 || rect.top > window.innerHeight) {
      setIsOpen(false);
      return;
    }

    const dropdownMaxHeight = 200;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpwards = spaceBelow < dropdownMaxHeight && rect.top > dropdownMaxHeight;

    const width = Math.max(rect.width, 240);
    // Ensure dropdown doesn't overflow horizontally
    const left = Math.max(10, Math.min(rect.left, window.innerWidth - width - 10));

    setCoords({
      left,
      width,
      openUpwards,
      top: openUpwards ? undefined : rect.bottom + 4,
      bottom: openUpwards ? window.innerHeight - rect.top + 4 : undefined,
      maxHeight: openUpwards
        ? Math.min(dropdownMaxHeight, rect.top - 10)
        : Math.min(dropdownMaxHeight, window.innerHeight - rect.bottom - 10),
    });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();

    // Recalculate position on scroll (useCapture=true to catch inner scrolls like modal & table) and window resize
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [isOpen, updatePosition]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target) &&
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const currentMaterial = useMemo(() => {
    if (!value) return null;
    return materials.find((m) => String(m.id) === String(value));
  }, [value, materials]);

  const displayName = currentMaterial?.material_name || materialName || '';

  useEffect(() => {
    if (!isOpen) {
      setQuery(displayName);
    }
  }, [displayName, isOpen]);

  const fullMaterialsList = useMemo(() => {
    if (value && !materials.some((m) => String(m.id) === String(value))) {
      return [{ id: value, material_name: materialName || `Material #${value}` }, ...materials];
    }
    return materials;
  }, [value, materialName, materials]);

  const filteredMaterials = useMemo(() => {
    const q = (query || '').trim().toLowerCase();
    if (!q) return fullMaterialsList;
    return fullMaterialsList.filter((m) =>
      (m.material_name || '').toLowerCase().includes(q)
    );
  }, [fullMaterialsList, query]);

  const handleSelect = (matId) => {
    onChange(matId ? String(matId) : '');
    const selected = fullMaterialsList.find((m) => String(m.id) === String(matId));
    setQuery(selected ? selected.material_name : '');
    setIsOpen(false);
    setHighlightedIndex(-1);
  };

  const handleBlur = () => {
    setTimeout(() => {
      if (
        containerRef.current?.contains(document.activeElement) ||
        dropdownRef.current?.contains(document.activeElement)
      ) {
        return;
      }
      setIsOpen(false);
      const val = (query || '').trim().toLowerCase();
      if (!val) {
        if (value) onChange('');
        setQuery('');
        return;
      }
      const matched = fullMaterialsList.find(
        (m) => (m.material_name || '').toLowerCase() === val
      );
      if (matched) {
        if (String(value) !== String(matched.id)) {
          onChange(String(matched.id));
        }
        setQuery(matched.material_name);
      } else {
        setQuery(displayName);
      }
    }, 180);
  };

  const handleKeyDown = (e) => {
    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setIsOpen(true);
        setHighlightedIndex(0);
        return;
      }
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        prev < filteredMaterials.length - 1 ? prev + 1 : 0
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        prev > 0 ? prev - 1 : filteredMaterials.length - 1
      );
    } else if (e.key === 'Enter') {
      if (isOpen && highlightedIndex >= 0 && highlightedIndex < filteredMaterials.length) {
        e.preventDefault();
        handleSelect(filteredMaterials[highlightedIndex].id);
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  return (
    <div ref={containerRef} style={{ position: 'relative', width: '100%' }}>
      <div style={{ position: 'relative', width: '100%', display: 'flex', alignItems: 'center' }}>
        <input
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isOpen}
          autoComplete="off"
          className="quotation-table-input"
          style={{
            paddingRight: (value || query) ? '50px' : '28px',
            fontSize: '0.86rem',
            height: '36px',
            background: '#ffffff',
          }}
          placeholder={materialsLoading ? 'Loading materials...' : placeholder}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
            setHighlightedIndex(0);
          }}
          onFocus={() => {
            setIsOpen(true);
            setHighlightedIndex(-1);
          }}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
        />

        <div style={{ position: 'absolute', right: '4px', display: 'flex', alignItems: 'center', gap: '2px' }}>
          {(value || query) && (
            <button
              type="button"
              className="combobox-clear-btn"
              title="Clear material"
              aria-label="Clear material"
              onMouseDown={(e) => {
                e.preventDefault();
                handleSelect('');
                setIsOpen(true);
                setHighlightedIndex(-1);
              }}
              style={{
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                padding: '2px',
                color: '#94a3b8',
                display: 'flex',
                alignItems: 'center',
                borderRadius: '4px',
              }}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          )}

          <button
            type="button"
            className="combobox-toggle-btn"
            title={isOpen ? "Close list" : "Open material list"}
            aria-label={isOpen ? "Close list" : "Open material list"}
            tabIndex={-1}
            onMouseDown={(e) => {
              e.preventDefault();
              setIsOpen((prev) => !prev);
            }}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              padding: '2px',
              color: '#64748b',
              display: 'flex',
              alignItems: 'center',
              borderRadius: '4px',
            }}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{
                transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                transition: 'transform 0.15s ease',
              }}
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>
        </div>
      </div>

      {isOpen && mounted && coords && typeof document !== 'undefined' && createPortal(
        <div
          ref={dropdownRef}
          className="combobox-dropdown-menu"
          role="listbox"
          style={{
            position: 'fixed',
            top: coords.top !== undefined ? `${coords.top}px` : 'auto',
            bottom: coords.bottom !== undefined ? `${coords.bottom}px` : 'auto',
            left: `${coords.left}px`,
            width: `${coords.width}px`,
            maxHeight: `${coords.maxHeight}px`,
            background: '#ffffff',
            borderRadius: '8px',
            border: '1.5px solid #cbd5e1',
            boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.18), 0 8px 10px -6px rgba(0, 0, 0, 0.12)',
            zIndex: 99999,
            overflowY: 'auto',
            padding: '4px 0',
          }}
        >
          {filteredMaterials.length > 0 ? (
            filteredMaterials.map((mat, idx) => {
              const isSelected = String(value) === String(mat.id);
              const isHighlighted = idx === highlightedIndex;

              return (
                <div
                  key={mat.id || idx}
                  role="option"
                  aria-selected={isSelected}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelect(mat.id);
                  }}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  style={{
                    padding: '7px 12px',
                    fontSize: '0.84rem',
                    color: isSelected ? '#1d4ed8' : '#1e293b',
                    fontWeight: isSelected ? 600 : 400,
                    background: isHighlighted ? '#f1f5f9' : isSelected ? '#eff6ff' : 'transparent',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {mat.material_name}
                  </span>
                  {isSelected && (
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginLeft: 6 }}>
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  )}
                </div>
              );
            })
          ) : (
            <div style={{ padding: '8px 12px', textAlign: 'center', color: '#64748b', fontSize: '0.8rem' }}>
              {materialsLoading ? 'Loading materials...' : 'No materials found'}
            </div>
          )}
        </div>,
        document.body
      )}
    </div>
  );
}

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

export default function ChallanPageView() {
  const { canCreate, canEdit, canDelete } = usePermissions();
  // ==========================================
  // STATE: CHALLANS LIST
  // ==========================================
  const [challans, setChallans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // ==========================================
  // STATE: DROPDOWN DATA
  // ==========================================
  const [sites, setSites] = useState([]);
  const [sitesLoading, setSitesLoading] = useState(false);
  const [quotations, setQuotations] = useState([]);
  const [quotationsLoading, setQuotationsLoading] = useState(false);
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
  const [siteComboboxOpen, setSiteComboboxOpen] = useState(false);
  const [siteHighlightedIndex, setSiteHighlightedIndex] = useState(-1);
  const siteComboboxRef = useRef(null);

  // Returnable materials loading state
  const [returnableMaterialsLoading, setReturnableMaterialsLoading] = useState(false);
  const [returnableMaterialsError, setReturnableMaterialsError] = useState(null);

  // ==========================================
  // STATE: QUOTATIONS (FOR QUOTATION NUMBER COMBOBOX)
  // ==========================================
  const [quotationComboboxOpen, setQuotationComboboxOpen] = useState(false);
  const [quotationSearch, setQuotationSearch] = useState('');
  const [quotationHighlightedIndex, setQuotationHighlightedIndex] = useState(-1);
  const quotationComboboxRef = useRef(null);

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
  // STATE: MODALS & ACTIVE RECORD
  // ==========================================
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isViewOpen, setIsViewOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [activeChallan, setActiveChallan] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [viewLoading, setViewLoading] = useState(false);
  const [quotationFetching, setQuotationFetching] = useState(false);

  // Form State
  const initialChallanForm = {
    id: '',
    challan_type: 'Taken',
    date_and_time: '',
    site_id: '',
    site_address: '',
    quotation_id: '',
    party_id: null,
    customer_name: '',
    customer_address: '',
    mobile_number: '',
    vehicle_no: '',
    challan_number: '',
    labour: false,
    oil_cleaning: false,
    advance_payment: '',
  };

  const createEmptyItem = (issueDate = '') => ({
    id: Date.now() + Math.random(),
    material_id: '',
    material_name: '',
    qty: null,
    taken_qty: null,
    return_qty: null,
    scrap_qty: null,
    excess_qty: null,
    remarks: '',
    issue_date: issueDate || '',
  });

  const [form, setForm] = useState(initialChallanForm);
  const [formErrors, setFormErrors] = useState({});
  const [items, setItems] = useState([createEmptyItem()]);

  // Always ensure items has at least one row when create or edit is open (for Taken mode)
  useEffect(() => {
    if (isCreateOpen || isEditOpen) {
      if (form.challan_type !== 'Return') {
        setItems((prev) => (Array.isArray(prev) && prev.length > 0 ? prev : [createEmptyItem(form.date_and_time)]));
      }
    }
  }, [isCreateOpen, isEditOpen, form.challan_type, form.date_and_time]);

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

  // Format Date & Time for display without timezone conversion
  const formatDateTime = formatDisplayDateTime;

  // Format Date for display as DD-MM-YYYY (e.g. 10-11-2026)
  const formatDisplayDateDMY = (dateVal) => {
    if (!dateVal) return '-';
    const str = String(dateVal).slice(0, 10);
    const parts = str.split('-');
    if (parts.length === 3 && parts[0].length === 4) {
      const [year, month, day] = parts;
      return `${String(day).padStart(2, '0')}-${String(month).padStart(2, '0')}-${year}`;
    }
    try {
      const d = new Date(dateVal);
      if (isNaN(d.getTime())) return '-';
      const day = String(d.getDate()).padStart(2, '0');
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const year = d.getFullYear();
      return `${day}-${month}-${year}`;
    } catch {
      return '-';
    }
  };

  // Dynamically calculate Days Held based on open_date vs today
  const calculateDaysHeld = (openDateVal) => {
    if (!openDateVal) return null;
    try {
      const str = String(openDateVal).slice(0, 10);
      const parts = str.split('-');
      if (parts.length === 3 && parts[0].length === 4) {
        const [y, m, d] = parts.map(Number);
        if (isNaN(y) || isNaN(m) || isNaN(d)) return null;
        const openDate = new Date(y, m - 1, d);
        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const diffDays = Math.floor((today - openDate) / (1000 * 60 * 60 * 24));
        return Math.max(0, diffDays);
      }
      const d = new Date(openDateVal);
      if (isNaN(d.getTime())) return null;
      const openDate = new Date(d.getFullYear(), d.getMonth(), d.getDate());
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const diffDays = Math.floor((today - openDate) / (1000 * 60 * 60 * 24));
      return Math.max(0, diffDays);
    } catch {
      return null;
    }
  };

  // ==========================================
  // DATA FETCHING: CHALLANS
  // ==========================================
  const fetchChallans = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/challans');
      const data = await res.json();
      if (data.success && Array.isArray(data.challans)) {
        setChallans(data.challans);
      } else {
        showToast(data.message || 'Failed to load challans.', 'error');
      }
    } catch (err) {
      console.error('Failed to fetch challans:', err);
      showToast('Network error while loading challans.', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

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
            if (!map[cleanName.toLowerCase()]) {
              map[cleanName.toLowerCase()] = partyObj;
            }
            map[String(p.id)] = partyObj;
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
      setForm((prev) => ({ ...prev, site_address: '', site_id: null }));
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

        // When sites are fetched for selected customer:
        // Do NOT automatically select the first site. Keep site_address empty until user manually selects.
        // If site_address is already set on the form (e.g. edit mode or quotation import), preserve and sync matching site_id.
        if (mapped.length > 0) {
          setForm((prev) => {
            if (prev.site_address) {
              const matching = mapped.find(
                (s) => s.formattedAddress.toLowerCase() === prev.site_address.trim().toLowerCase() || String(s.id) === String(prev.site_id)
              );
              if (matching) {
                return {
                  ...prev,
                  site_address: matching.formattedAddress,
                  site_id: matching.id,
                };
              }
            }
            return prev;
          });
        } else {
          setForm((prev) => (prev.challan_type === 'Return' ? prev : { ...prev, site_address: '', site_id: null }));
        }
      } else {
        setSitesList([]);
        setForm((prev) => (prev.challan_type === 'Return' ? prev : { ...prev, site_address: '', site_id: null }));
      }
    } catch (err) {
      console.error('Error fetching sites for party:', err);
      setSitesList([]);
      setForm((prev) => (prev.challan_type === 'Return' ? prev : { ...prev, site_address: '', site_id: null }));
    } finally {
      setSitesLoading(false);
    }
  }, []);

  // ==========================================
  // DATA FETCHING: RETURNABLE MATERIALS FOR RETURN MODE
  // Calls /api/challans/returnable-materials using customer/party (or legacy site_id)
  // Calculates material balance (Total Taken - Total Returned)
  // ==========================================
  const fetchReturnableMaterials = useCallback(async (lookup, excludeChallanNo = null, existingItems = null) => {
    const paramsObj =
      lookup && typeof lookup === 'object'
        ? lookup
        : { siteId: lookup };
    const { siteId = null, partyId = null, customerName = '' } = paramsObj;

    if (!siteId && !partyId && !String(customerName || '').trim()) {
      setItems([]);
      return;
    }
    try {
      setReturnableMaterialsLoading(true);
      setReturnableMaterialsError(null);
      const qs = new URLSearchParams();
      if (siteId) qs.set('site_id', String(siteId));
      if (partyId) qs.set('party_id', String(partyId));
      if (String(customerName || '').trim()) qs.set('customer_name', String(customerName).trim());
      if (excludeChallanNo) {
        qs.set('exclude_challan_id', String(excludeChallanNo));
      }
      const res = await fetch(`/api/challans/returnable-materials?${qs.toString()}`);
      const data = await res.json();

      if (data.success && Array.isArray(data.materials)) {
        const existingMap = new Map();
        if (Array.isArray(existingItems)) {
          existingItems.forEach((it) => {
            existingMap.set(String(it.material_id), it);
          });
        }

        const mapped = data.materials.map((m) => {
          const matIdStr = String(m.material_id);
          const existing = existingMap.get(matIdStr);
          const rawExistingRet = existing
            ? (existing.return_qty !== undefined ? existing.return_qty : existing.qty)
            : null;
          const hasExistingRet =
            rawExistingRet !== undefined &&
            rawExistingRet !== null &&
            String(rawExistingRet).trim() !== '';
          const retQtyStr = hasExistingRet ? String(rawExistingRet) : null;
          const hasExistingExcess =
            existing &&
            existing.excess_qty !== undefined &&
            existing.excess_qty !== null &&
            String(existing.excess_qty).trim() !== '';
          const excessQtyStr = hasExistingExcess
            ? String(Number(existing.excess_qty) || 0)
            : retQtyStr !== null
            ? String(calcExcessQty(retQtyStr, m.balance_qty))
            : null;
          const hasExistingScrap =
            existing &&
            existing.scrap_qty !== undefined &&
            existing.scrap_qty !== null &&
            String(existing.scrap_qty).trim() !== '';
          const scrapQtyStr = hasExistingScrap ? String(existing.scrap_qty) : null;
          const takenQtyVal =
            m.balance_qty !== undefined && m.balance_qty !== null && Number(m.balance_qty) !== 0
              ? m.balance_qty
              : null;
          return {
            id: m.material_id,
            material_id: matIdStr,
            material_name: m.material_name,
            taken_qty: takenQtyVal, // Outstanding balance eligible for return, or null if 0/unset
            return_qty: retQtyStr,
            scrap_qty: scrapQtyStr,
            excess_qty: excessQtyStr,
            remarks: existing?.remarks || '',
          };
        });

        // In edit mode, if an existing returned item is not in the list (e.g. balance is 0 without this challan)
        if (Array.isArray(existingItems)) {
          existingItems.forEach((it) => {
            const matIdStr = String(it.material_id);
            if (!mapped.some((m) => m.material_id === matIdStr)) {
              const rawRet = it.return_qty !== undefined ? it.return_qty : it.qty;
              const hasRet = rawRet !== undefined && rawRet !== null && String(rawRet).trim() !== '';
              const retNum = hasRet ? Number(rawRet) : 0;
              const excessNum = Number(it.excess_qty) || 0;
              const takenCalc = Math.max(0, retNum - excessNum);
              const hasScrap = it.scrap_qty !== undefined && it.scrap_qty !== null && String(it.scrap_qty).trim() !== '';
              const hasExcess = it.excess_qty !== undefined && it.excess_qty !== null && String(it.excess_qty).trim() !== '';
              mapped.push({
                id: it.material_id,
                material_id: matIdStr,
                material_name: it.material_name || `Material #${it.material_id}`,
                taken_qty: takenCalc !== 0 ? takenCalc : null,
                return_qty: hasRet ? String(retNum) : null,
                scrap_qty: hasScrap ? String(it.scrap_qty) : null,
                excess_qty: hasExcess ? String(excessNum) : null,
                remarks: it.remarks || '',
              });
            }
          });
        }

        setItems(mapped);
      } else {
        setItems([]);
        if (data.message) {
          setReturnableMaterialsError(data.message);
        }
      }
    } catch (err) {
      console.error('Error fetching returnable materials:', err);
      setReturnableMaterialsError('Failed to load returnable materials.');
      setItems([]);
    } finally {
      setReturnableMaterialsLoading(false);
    }
  }, []);

  // ==========================================
  // DATA FETCHING: SITES
  // ==========================================
  const fetchSites = useCallback(async () => {
    try {
      setSitesLoading(true);
      const res = await fetch('/api/sites');
      const data = await res.json();
      if (data.success && Array.isArray(data.sites)) {
        setSites(data.sites);
      }
    } catch (err) {
      console.error('Failed to fetch sites:', err);
    } finally {
      setSitesLoading(false);
    }
  }, []);

  // ==========================================
  // DATA FETCHING: QUOTATIONS
  // ==========================================
  const fetchQuotations = useCallback(async () => {
    try {
      setQuotationsLoading(true);
      const res = await fetch('/api/quotations');
      const data = await res.json();
      if (data.success && Array.isArray(data.quotations)) {
        setQuotations(data.quotations);
      }
    } catch (err) {
      console.error('Failed to fetch quotations:', err);
    } finally {
      setQuotationsLoading(false);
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

  // Sorted materials for clean dropdown UX
  const sortedMaterials = useMemo(() => {
    return [...materials].sort((a, b) =>
      (a.material_name || '').localeCompare(b.material_name || '', undefined, { sensitivity: 'base' })
    );
  }, [materials]);

  // ==========================================
  // INITIAL LOAD
  // ==========================================
  // Initial load
  useEffect(() => {
    fetchChallans();
    fetchSites();
    fetchQuotations();
    fetchMaterials();
    fetchPartyNames();
  }, [fetchChallans, fetchSites, fetchQuotations, fetchMaterials, fetchPartyNames]);

  // Close comboboxes when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (comboboxRef.current && !comboboxRef.current.contains(event.target)) {
        setComboboxOpen(false);
      }
      if (siteComboboxRef.current && !siteComboboxRef.current.contains(event.target)) {
        setSiteComboboxOpen(false);
      }
      if (quotationComboboxRef.current && !quotationComboboxRef.current.contains(event.target)) {
        setQuotationComboboxOpen(false);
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
      : (partiesMap[selectedPartyName.toLowerCase()] || partiesMap[selectedPartyName.trim().toLowerCase()]);

    // Only fetch by name if no specific party object with id was provided
    if (!partyDetails || !partyDetails.id) {
      try {
        const res = await fetch(`/api/parties?name=${encodeURIComponent(selectedPartyName)}`);
        const data = await res.json();
        if (data.success && (data.party || data.vendor)) {
          const matched = data.party || data.vendor;
          partyDetails = {
            id: matched.id,
            party_id: matched.id,
            party_name: matched.party_name,
            address_line1: matched.address_line1 || '',
            address_line2: matched.address_line2 || '',
            place: matched.place || '',
            state: matched.state || '',
            pincode: matched.pincode || '',
            mobile: matched.mobile || '',
          };
          setPartiesMap((prev) => ({
            ...prev,
            [selectedPartyName.toLowerCase()]: partyDetails,
            [String(matched.id)]: partyDetails,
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
      party_id: partyId,
      customer_name: selectedPartyName,
      customer_address: autoAddress,
      mobile_number: partyDetails?.mobile || '',
      site_address: '',
      site_id: null,
    }));

    setFormErrors((prev) => ({
      ...prev,
      customer_name: null,
      mobile_number: null,
      site_address: null,
      site_id: null,
    }));
    setComboboxOpen(false);
    setHighlightedIndex(-1);
    setSitesList([]);

    // Fetch site addresses for the selected party in both Taken and Return modes
    if (partyId) {
      fetchSitesForParty(partyId);
    }

    // In Return mode, load returnable materials immediately for the selected customer/party
    if (form.challan_type === 'Return') {
      fetchReturnableMaterials(
        { partyId, customerName: selectedPartyName },
        isEditOpen && activeChallan?.challan_type === 'Return' ? activeChallan.id : null,
        isEditOpen && activeChallan?.challan_type === 'Return' ? activeChallan.items : null
      );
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
        party_id: null,
        customer_name: value,
        customer_address: '',
        mobile_number: '',
        site_address: '',
        site_id: null,
      }));
      setSitesList([]);
      if (form.challan_type === 'Return') {
        setItems([]);
        setReturnableMaterialsError(null);
      }
    } else {
      setForm((prev) => ({ ...prev, party_id: null, customer_name: value }));
    }
    setComboboxOpen(true);
    setHighlightedIndex(0);
    if (formErrors.customer_name) {
      setFormErrors((prev) => ({ ...prev, customer_name: null }));
    }
  };

  // Combobox: enforce selecting an existing party on blur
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
          party_id: null,
          customer_name: '',
          customer_address: '',
          mobile_number: '',
          site_address: '',
          site_id: null,
        }));
        setSitesList([]);
        if (form.challan_type === 'Return') {
          setItems([]);
          setReturnableMaterialsError(null);
        }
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
          party_id: null,
          customer_name: '',
          customer_address: '',
          mobile_number: '',
          site_address: '',
          site_id: null,
        }));
        setSitesList([]);
        if (form.challan_type === 'Return') {
          setItems([]);
          setReturnableMaterialsError(null);
        }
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
    if (formErrors.site_address || formErrors.site_id) {
      setFormErrors((prev) => ({ ...prev, site_address: null, site_id: null }));
    }
    if (form.challan_type === 'Return') {
      fetchReturnableMaterials(
        { siteId: siteItem.id, partyId: form.party_id, customerName: form.customer_name },
        isEditOpen && activeChallan?.challan_type === 'Return' ? activeChallan.id : null,
        isEditOpen && activeChallan?.challan_type === 'Return' ? activeChallan.items : null
      );
    }
  };

  // Combobox: user types into site address input to filter
  const handleSiteAddressChange = (e) => {
    const value = e.target.value;
    const matched = sitesList.find(
      (s) => s.formattedAddress.toLowerCase() === value.trim().toLowerCase()
    );
    const nextSiteId = matched ? matched.id : null;
    setForm((prev) => ({
      ...prev,
      site_address: value,
      site_id: nextSiteId,
    }));
    setSiteComboboxOpen(true);
    setSiteHighlightedIndex(0);
    if (formErrors.site_address || formErrors.site_id) {
      setFormErrors((prev) => ({ ...prev, site_address: null, site_id: null }));
    }
    if (form.challan_type === 'Return') {
      if (nextSiteId) {
        fetchReturnableMaterials(
          { siteId: nextSiteId, partyId: form.party_id, customerName: form.customer_name },
          isEditOpen && activeChallan?.challan_type === 'Return' ? activeChallan.id : null,
          isEditOpen && activeChallan?.challan_type === 'Return' ? activeChallan.items : null
        );
      } else if (!value || !value.trim()) {
        fetchReturnableMaterials(
          { partyId: form.party_id, customerName: form.customer_name },
          isEditOpen && activeChallan?.challan_type === 'Return' ? activeChallan.id : null,
          isEditOpen && activeChallan?.challan_type === 'Return' ? activeChallan.items : null
        );
      }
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
  // FILTERED CHALLANS (SEARCH)
  // Search Challan Number, Customer Name, Site, Vehicle Number, and Challan Type
  // ==========================================
  const filteredChallans = useMemo(() => {
    if (!search.trim()) return challans;
    const q = search.toLowerCase().trim();
    return challans.filter((item) => {
      const cNum = String(item.id || '').toLowerCase();
      const cNumber = String(item.challan_number ?? '').toLowerCase();
      const cName = (item.customer_name || '').toLowerCase();
      const vNum = (item.vehicle_no || '').toLowerCase();
      const sAddr = (item.site_address1 || '').toLowerCase();
      const sPlace = (item.place || '').toLowerCase();
      const pName = (item.party_name || '').toLowerCase();
      const sDisplay = (item.site_display || '').toLowerCase();
      const cType = (item.challan_type || '').toLowerCase();
      return (
        cNum.includes(q) ||
        cNumber.includes(q) ||
        cName.includes(q) ||
        vNum.includes(q) ||
        sAddr.includes(q) ||
        sPlace.includes(q) ||
        pName.includes(q) ||
        sDisplay.includes(q) ||
        cType.includes(q)
      );
    });
  }, [challans, search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredChallans.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedChallans = useMemo(() => {
    const start = (safeCurrentPage - 1) * pageSize;
    return filteredChallans.slice(start, start + pageSize);
  }, [filteredChallans, safeCurrentPage, pageSize]);

  // ==========================================
  // ITEM AMOUNTS & TOTALS CALCULATION
  // ==========================================
  const calculateItemAmount = (qty, rate) => {
    const q = parseInt(qty, 10) || 0;
    const r = parseFloat(rate) || 0;
    return (q * r).toFixed(2);
  };



  // ==========================================
  // ITEMS ROW ACTIONS
  // ==========================================
  const handleAddItemRow = () => {
    setItems((prev) => {
      const currentList = Array.isArray(prev) && prev.length > 0 ? prev : [createEmptyItem(form.date_and_time)];
      return [...currentList, createEmptyItem(form.date_and_time)];
    });
  };

  const handleRemoveItemRow = (indexToRemove) => {
    setItems((prev) => {
      if (form.challan_type === 'Return') {
        return (prev || []).filter((_, idx) => idx !== indexToRemove);
      }
      if (!Array.isArray(prev) || prev.length <= 1) {
        return [createEmptyItem(form.date_and_time)];
      }
      return prev.filter((_, idx) => idx !== indexToRemove);
    });
  };

  const handleItemChange = (index, field, value) => {
    setItems((prev) => {
      const currentList = Array.isArray(prev) && prev.length > 0 ? [...prev] : [createEmptyItem(form.date_and_time)];
      const item = { ...currentList[index] };

      if (field === 'material_id') {
        item.material_id = value;
        const selectedMat = materials.find((m) => String(m.id) === String(value));
        if (selectedMat) {
          item.material_name = selectedMat.material_name;
          if (!item.issue_date) {
            item.issue_date = form.date_and_time || '';
          }
        } else {
          item.material_name = '';
        }
      } else if (field === 'qty') {
        item.qty = value === '' ? null : value;
      } else {
        item[field] = value;
      }

      currentList[index] = item;
      return currentList;
    });
  };

  // Switch Challan Type between 'Taken' and 'Return'
  const handleChallanTypeChange = (newType) => {
    if (newType === form.challan_type) return;

    if (newType === 'Return') {
      const hadQuotation = Boolean(form.quotation_id);
      const updatedCustomerName = hadQuotation ? '' : form.customer_name;
      const updatedPartyId = hadQuotation ? null : form.party_id;
      const updatedSiteAddress = hadQuotation ? '' : form.site_address;
      const updatedSiteId = hadQuotation ? null : form.site_id;

      setForm((prev) => ({
        ...prev,
        challan_type: 'Return',
        quotation_id: '',
        labour: false,
        oil_cleaning: false,
        advance_payment: '',
        customer_name: updatedCustomerName,
        customer_address: hadQuotation ? '' : prev.customer_address,
        mobile_number: hadQuotation ? '' : prev.mobile_number,
        site_address: updatedSiteAddress,
        site_id: updatedSiteId,
      }));
      if (hadQuotation) {
        setSitesList([]);
      }
      setSiteComboboxOpen(false);
      setQuotationSearch('');
      setQuotationComboboxOpen(false);
      setQuotationHighlightedIndex(-1);
      if (updatedSiteId || updatedCustomerName?.trim()) {
        fetchReturnableMaterials({
          siteId: updatedSiteId,
          partyId: updatedPartyId,
          customerName: updatedCustomerName,
        });
      } else {
        setItems([]);
      }
      setFormErrors({});
    } else {
      setForm((prev) => ({
        ...prev,
        challan_type: 'Taken',
        labour: false,
        oil_cleaning: false,
        advance_payment: '',
      }));
      if (form.party_id && sitesList.length === 0) {
        fetchSitesForParty(form.party_id);
      }
      setItems([createEmptyItem(form.date_and_time)]);
      setFormErrors({});
    }
  };

  // When quotation is selected, automatically fetch and populate Customer Name, Mobile Number, Address, and Material Items.
  // When switching back to "None" or clearing quotation, completely clear Customer Name, Mobile Number, Address, and reset Items table.
  const handleQuotationSelect = async (qNum) => {
    if (!qNum) {
      setForm((prev) => ({
        ...prev,
        quotation_id: '',
        customer_name: '',
        mobile_number: '',
        customer_address: '',
        site_address: '',
        site_id: '',
        advance_payment: '',
      }));
      setSitesList([]);
      setItems([createEmptyItem(form.date_and_time)]);
      setFormErrors((prev) => ({
        ...prev,
        customer_name: null,
        mobile_number: null,
        customer_address: null,
        site_address: null,
        site_id: null,
        advance_payment: null,
        items: null,
      }));
      showToast('Quotation cleared. Customer details and material items have been reset.', 'info');
      return;
    }

    setForm((prev) => ({ ...prev, quotation_id: qNum }));
    setQuotationFetching(true);

    try {
      const res = await fetch(`/api/quotations/${qNum}`);
      const data = await res.json();

      if (data.success && data.quotation) {
        const q = data.quotation;

        // 1. Fetch corresponding Party Name and Mobile Number associated with that Party from parties
        let partyName = q.customer_name || '';
        let partyMobile = q.party_mobile || q.mobile_number || '';
        let partyId = q.party_id ? String(q.party_id) : '';
        let partyDetails = null;

        // Look up in partiesMap (indexed by ID or Name)
        if (partyId && partiesMap[partyId]) {
          partyDetails = partiesMap[partyId];
        } else if (partyName && partiesMap[partyName.trim().toLowerCase()]) {
          partyDetails = partiesMap[partyName.trim().toLowerCase()];
        }

        if (partyDetails) {
          if (!partyName && partyDetails.party_name) partyName = partyDetails.party_name;
          if (!partyMobile && partyDetails.mobile) partyMobile = partyDetails.mobile;
          if (!partyId && partyDetails.id) partyId = String(partyDetails.id);
        }

        // If partyMobile is still missing, fetch directly from /api/parties
        if (!partyMobile) {
          try {
            const queryParam = partyId ? `id=${partyId}` : (partyName ? `name=${encodeURIComponent(partyName)}` : '');
            if (queryParam) {
              const pRes = await fetch(`/api/parties?${queryParam}`);
              const pData = await pRes.json();
              if (pData.success && (pData.party || pData.vendor)) {
                const pObj = pData.party || pData.vendor;
                if (!partyName && pObj.party_name) partyName = pObj.party_name;
                if (pObj.mobile) partyMobile = pObj.mobile;
                if (!partyId && pObj.id) partyId = String(pObj.id);
                setPartiesMap((prev) => ({
                  ...prev,
                  [partyName.trim().toLowerCase()]: pObj,
                  [String(pObj.id)]: pObj,
                }));
              }
            }
          } catch (pErr) {
            console.error('Error fetching party mobile for quotation:', pErr);
          }
        }

        const qSiteAddr = q.site_address || '';
        const qSiteId = q.site_id ? String(q.site_id) : '';

        // Extract Total Deposit Amount from selected quotation and format for Advance Payment field
        const rawDeposit = q.total_deposit_amount !== undefined && q.total_deposit_amount !== null
          ? q.total_deposit_amount
          : q.total_deposite_amount;
        const depositNum = parseFloat(rawDeposit);
        const autoAdvancePayment = !isNaN(depositNum) && depositNum > 0
          ? (depositNum % 1 === 0 ? String(depositNum) : depositNum.toFixed(2))
          : '';

        // Automatically update Customer Name, Mobile Number, Customer Address, Site Address, and Advance Payment
        selectedPartyIdRef.current = partyId ? Number(partyId) : null;
        customerNameValRef.current = partyName;
        setForm((prev) => ({
          ...prev,
          quotation_id: qNum,
          party_id: partyId ? Number(partyId) : null,
          customer_name: partyName,
          mobile_number: partyMobile || '',
          customer_address: q.customer_address || (partyDetails ? formatCustomerAddress(partyDetails) : prev.customer_address || ''),
          site_address: qSiteAddr,
          site_id: qSiteId,
          advance_payment: autoAdvancePayment,
        }));

        setFormErrors((prev) => ({
          ...prev,
          customer_name: null,
          mobile_number: null,
          customer_address: null,
          site_address: null,
          site_id: null,
          advance_payment: null,
          items: null,
        }));

        if (partyId) {
          fetchSitesForParty(partyId);
        } else if (partyName) {
          const p = partiesMap[partyName.trim().toLowerCase()];
          if (p?.id) {
            fetchSitesForParty(p.id);
          } else {
            fetch(`/api/parties?search=${encodeURIComponent(partyName)}`)
              .then((r) => r.json())
              .then((pData) => {
                const matched = pData.parties?.find(
                  (party) => party.party_name?.trim().toLowerCase() === partyName.trim().toLowerCase()
                );
                if (matched) fetchSitesForParty(matched.id);
              })
              .catch((e) => console.error(e));
          }
        }

        // 2. Automatically populate Challan Material Items Table
        if (Array.isArray(q.items) && q.items.length > 0) {
          const mappedItems = q.items.map((it) => {
            const qtyStr =
              it.qty !== undefined && it.qty !== null && String(it.qty).trim() !== '' && Number(it.qty) !== 0
                ? String(parseInt(it.qty, 10))
                : null;

            return {
              id: Date.now() + Math.random(),
              material_id: String(it.material_id),
              material_name: it.material_name || '',
              qty: qtyStr,
              taken_qty: null,
              return_qty: null,
              scrap_qty: null,
              excess_qty: null,
              remarks: it.remarks || '',
              issue_date: form.date_and_time || '',
            };
          });

          setItems(mappedItems);
          const depositMsg = autoAdvancePayment ? `, Advance Payment (${formatCurrency(depositNum)})` : '';
          showToast(`Populated customer details${depositMsg} & ${mappedItems.length} material items from Quotation ${qNum}`, 'success');
        } else {
          setItems([createEmptyItem(form.date_and_time)]);
          const depositMsg = autoAdvancePayment ? ` & Advance Payment (${formatCurrency(depositNum)})` : '';
          showToast(`Populated customer details${depositMsg} from Quotation ${qNum} (no material items found)`, 'info');
        }
      } else {
        showToast(data.message || 'Failed to fetch quotation details.', 'error');
      }
    } catch (err) {
      console.error('Error fetching quotation details:', err);
      showToast('Network error while fetching quotation details.', 'error');
    } finally {
      setQuotationFetching(false);
    }
  };

  // Helper: Format quotation option label
  const formatQuotationLabel = useCallback((q) => {
    if (!q) return '';
    return `${q.id} — ${q.customer_name}${q.project_name ? ` (${q.project_name})` : ''}`;
  }, []);

  // Sync quotationSearch text when form.quotation_id or quotations list changes
  useEffect(() => {
    if (!quotationComboboxOpen) {
      if (!form.quotation_id) {
        setQuotationSearch('');
      } else {
        const matched = quotations.find((q) => String(q.id) === String(form.quotation_id));
        if (matched) {
          setQuotationSearch(formatQuotationLabel(matched));
        } else {
          setQuotationSearch(String(form.quotation_id));
        }
      }
    }
  }, [form.quotation_id, quotations, quotationComboboxOpen, formatQuotationLabel]);

  // Filtered quotations for combobox search
  const filteredQuotations = useMemo(() => {
    const q = (quotationSearch || '').trim().toLowerCase();
    if (!q) return quotations;
    return quotations.filter((item) => {
      const num = String(item.id || '').toLowerCase();
      const cName = (item.customer_name || '').toLowerCase();
      const pName = (item.project_name || '').toLowerCase();
      const fullLabel = `${num} — ${cName} ${pName}`.toLowerCase();
      return num.includes(q) || cName.includes(q) || pName.includes(q) || fullLabel.includes(q);
    });
  }, [quotations, quotationSearch]);

  const handleSelectQuotationOption = (qNum) => {
    if (isEditOpen || form.challan_type === 'Return') return;
    setQuotationComboboxOpen(false);
    setQuotationHighlightedIndex(-1);
    if (!qNum) {
      setQuotationSearch('');
      handleQuotationSelect('');
    } else {
      const q = quotations.find((item) => String(item.id) === String(qNum));
      setQuotationSearch(q ? formatQuotationLabel(q) : String(qNum));
      handleQuotationSelect(String(qNum));
    }
  };

  const handleQuotationSearchChange = (e) => {
    if (isEditOpen || form.challan_type === 'Return') return;
    setQuotationSearch(e.target.value);
    setQuotationComboboxOpen(true);
    setQuotationHighlightedIndex(0);
  };

  const handleQuotationBlur = () => {
    if (isEditOpen || form.challan_type === 'Return') return;
    setTimeout(() => {
      setQuotationComboboxOpen(false);
      const val = (quotationSearch || '').trim();
      if (!val || val.toLowerCase() === 'none') {
        if (form.quotation_id) {
          handleQuotationSelect('');
        }
        setQuotationSearch('');
        return;
      }
      const matched = quotations.find(
        (q) =>
          String(q.id) === val ||
          formatQuotationLabel(q).toLowerCase() === val.toLowerCase()
      );
      if (matched) {
        if (String(form.quotation_id) !== String(matched.id)) {
          handleQuotationSelect(String(matched.id));
        }
        setQuotationSearch(formatQuotationLabel(matched));
      } else {
        const current = quotations.find((q) => String(q.id) === String(form.quotation_id));
        setQuotationSearch(current ? formatQuotationLabel(current) : (form.quotation_id ? String(form.quotation_id) : ''));
      }
    }, 180);
  };

  const handleQuotationKeyDown = (e) => {
    if (isEditOpen || form.challan_type === 'Return') return;
    const showNone = !quotationSearch.trim() || 'none'.includes(quotationSearch.trim().toLowerCase());
    const totalCount = filteredQuotations.length + (showNone ? 1 : 0);

    if (!quotationComboboxOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setQuotationComboboxOpen(true);
        setQuotationHighlightedIndex(0);
        return;
      }
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setQuotationHighlightedIndex((prev) => (prev < totalCount - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setQuotationHighlightedIndex((prev) => (prev > 0 ? prev - 1 : totalCount - 1));
    } else if (e.key === 'Enter') {
      if (quotationComboboxOpen && quotationHighlightedIndex >= 0 && quotationHighlightedIndex < totalCount) {
        e.preventDefault();
        if (showNone && quotationHighlightedIndex === 0) {
          handleSelectQuotationOption('');
        } else {
          const qIndex = showNone ? quotationHighlightedIndex - 1 : quotationHighlightedIndex;
          if (filteredQuotations[qIndex]) {
            handleSelectQuotationOption(String(filteredQuotations[qIndex].id));
          }
        }
      }
    } else if (e.key === 'Escape') {
      setQuotationComboboxOpen(false);
    }
  };

  // ==========================================
  // FORM VALIDATION
  // ==========================================
  const validateForm = () => {
    const errors = {};
    if (!form.customer_name?.trim()) {
      errors.customer_name = 'Customer Name is required.';
    }

    if (form.challan_type !== 'Return') {
      let finalSiteId = form.site_id ? Number(form.site_id) : null;
      if (!finalSiteId && form.site_address && sitesList.length > 0) {
        const found = sitesList.find(
          (s) => s.formattedAddress && s.formattedAddress.toLowerCase() === form.site_address.trim().toLowerCase()
        );
        if (found) finalSiteId = found.id;
      }
      if (!finalSiteId && form.site_address && sites.length > 0) {
        const found = sites.find(
          (s) => formatSiteAddress(s).toLowerCase() === form.site_address.trim().toLowerCase()
        );
        if (found) finalSiteId = found.id;
      }

      if (!finalSiteId) {
        errors.site_address = 'Site is required. Please select a valid site from the dropdown list.';
      }
    }

    const parsedChallanNumber = parseOptionalChallanNumber(form.challan_number);
    if (!parsedChallanNumber.valid) {
      errors.challan_number = parsedChallanNumber.message;
    } else if (parsedChallanNumber.value !== null) {
      const isDup = challans.some(
        (c) =>
          c.challan_number !== null &&
          c.challan_number !== undefined &&
          Number(c.challan_number) === parsedChallanNumber.value &&
          (!isEditOpen || Number(c.id) !== Number(activeChallan?.id))
      );
      if (isDup) {
        errors.challan_number = `Challan Number ${parsedChallanNumber.value} already exists. Please enter a unique Challan Number.`;
      }
    }

    if (form.challan_type === 'Return') {
      if (!items || items.length === 0) {
        errors.items = 'No returnable materials available for this customer.';
      } else {
        const positiveItems = items.filter(
          (it) => (parseInt(it.return_qty !== undefined ? it.return_qty : it.qty, 10) || 0) > 0
        );
        if (positiveItems.length === 0) {
          errors.items = 'Please enter a Return Qty greater than 0 for at least one material.';
        } else {
          for (let i = 0; i < items.length; i++) {
            const it = items[i];
            const rawRet = it.return_qty !== undefined ? it.return_qty : it.qty;
            const retQty = rawRet === null || rawRet === undefined || String(rawRet).trim() === ''
              ? 0
              : parseInt(rawRet, 10);
            const rawScrap = it.scrap_qty;
            const scrQty = rawScrap === null || rawScrap === undefined || String(rawScrap).trim() === ''
              ? 0
              : parseInt(rawScrap, 10);

            if (isNaN(retQty) || retQty < 0) {
              errors.items = `Return Qty for "${it.material_name}" cannot be negative.`;
              break;
            }
            if (isNaN(scrQty) || scrQty < 0) {
              errors.items = `Scrap Qty for "${it.material_name}" cannot be negative.`;
              break;
            }
            if (scrQty > retQty) {
              errors.items = `Scrap Qty (${scrQty}) cannot exceed Return Qty (${retQty}) for "${it.material_name}".`;
              break;
            }
          }
        }
      }
    } else {
      // Taken validations
      if (form.advance_payment !== undefined && form.advance_payment !== null && String(form.advance_payment).trim() !== '') {
        const advNum = parseFloat(form.advance_payment);
        if (isNaN(advNum) || advNum < 0) {
          errors.advance_payment = 'Advance payment cannot be negative.';
        }
      }

      if (!items || items.length === 0) {
        errors.items = 'At least one challan material item is required.';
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
        }
      }
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  // ==========================================
  // ACTION: OPEN CREATE MODAL
  // ==========================================
  const handleOpenCreate = () => {
    if (!canCreate) return;
    fetchChallans(); // Refresh list of challans
    fetchQuotations(); // Refresh list of quotations
    fetchMaterials();
    fetchSites();
    fetchPartyNames();

    setSitesList([]);
    setSiteComboboxOpen(false);
    setQuotationComboboxOpen(false);
    setQuotationSearch('');
    const defaultDateTime = getCurrentLocalDateTime();
    setForm({
      ...initialChallanForm,
      challan_type: 'Taken',
      date_and_time: defaultDateTime,
    });
    setFormErrors({});
    setItems([createEmptyItem(defaultDateTime)]);
    setIsCreateOpen(true);
  };

  // ==========================================
  // ACTION: SUBMIT CREATE CHALLAN
  // Automatically creates advance payment record in payments table for Taken
  // ==========================================
  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    if (!validateForm()) {
      showToast('Please fix the errors in the form before saving.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const isReturn = form.challan_type === 'Return';
      let finalSiteId = form.site_id ? Number(form.site_id) : null;
      if (!finalSiteId && form.site_address && sitesList.length > 0) {
        const found = sitesList.find(
          (s) => s.formattedAddress && s.formattedAddress.toLowerCase() === form.site_address.trim().toLowerCase()
        );
        if (found) finalSiteId = found.id;
      }
      if (!finalSiteId && form.site_address && sites.length > 0) {
        const found = sites.find(
          (s) => formatSiteAddress(s).toLowerCase() === form.site_address.trim().toLowerCase()
        );
        if (found) finalSiteId = found.id;
      }

      const parsedChallanNumber = parseOptionalChallanNumber(form.challan_number);
      const payload = {
        challan_type: form.challan_type === 'Return' ? 'Return' : 'Taken',
        customer_name: form.customer_name.trim(),
        site_id: finalSiteId,
        quotation_id: form.quotation_id ? Number(form.quotation_id) : null,
        customer_address: form.customer_address ? form.customer_address.trim() : null,
        mobile_number: form.mobile_number ? form.mobile_number.trim() : null,
        vehicle_no: form.vehicle_no ? form.vehicle_no.trim() : null,
        challan_number: parsedChallanNumber.valid ? parsedChallanNumber.value : null,
        labour: Boolean(form.labour),
        oil_cleaning: Boolean(form.oil_cleaning),
        advance_payment: isReturn ? 0 : (parseFloat(form.advance_payment) || 0),
        date_and_time: form.date_and_time ? toMySqlDateTime(form.date_and_time) : null,
        items: isReturn
          ? buildReturnPayloadItems(items)
          : items.map((it) => ({
              material_id: Number(it.material_id),
              qty: parseInt(it.qty, 10) || 0,
              remarks: it.remarks ? it.remarks.trim() : null,
              issue_date: form.date_and_time
                ? toMySqlDateTime(it.issue_date || form.date_and_time)
                : (it.issue_date ? toMySqlDateTime(it.issue_date) : null),
            })),
      };

      const res = await fetch('/api/challans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        if (data.code === 'DUPLICATE_CHALLAN_NUMBER' || res.status === 409) {
          setFormErrors((prev) => ({
            ...prev,
            challan_number: data.message || 'Challan Number already exists.',
          }));
        }
        showToast(data.message || 'Failed to create challan.', 'error');
        return;
      }

      setIsCreateOpen(false);
      showToast(
        `${form.challan_type} Challan ${data.challan?.id} created successfully!${
          payload.advance_payment > 0 ? ` (Advance payment of ${formatCurrency(payload.advance_payment)} recorded)` : ''
        }`,
        'success'
      );
      await fetchChallans();
    } catch (err) {
      console.error('Error creating challan:', err);
      showToast('Network error while creating challan.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // ==========================================
  // ACTION: OPEN EDIT MODAL
  // ==========================================
  const handleOpenEdit = async (challan) => {
    if (!canEdit) return;
    setActiveChallan(challan);
    setFormErrors({});
    fetchQuotations();
    fetchPartyNames();
    if (materials.length === 0) fetchMaterials();
    if (sites.length === 0) fetchSites();

    setSitesList([]);
    setSiteComboboxOpen(false);
    setSiteHighlightedIndex(-1);
    setQuotationComboboxOpen(false);
    setItems([createEmptyItem()]);
    setIsEditOpen(true);
    setSubmitting(true);

    try {
      const res = await fetch(`/api/challans/${challan.id}`);
      const data = await res.json();

      if (data.success && data.challan) {
        const c = data.challan;
        const dateVal = toDateTimeLocalValue(c.date_and_time);

        const isReturn = c.challan_type === 'Return';

        selectedPartyIdRef.current = c.party_id || null;
        customerNameValRef.current = c.customer_name || '';

        setForm({
          id: c.id,
          challan_type: isReturn ? 'Return' : 'Taken',
          date_and_time: dateVal,
          site_id: c.site_id ? String(c.site_id) : '',
          site_address: formatSiteAddress(c),
          quotation_id: isReturn ? '' : (c.quotation_id ? String(c.quotation_id) : ''),
          party_id: c.party_id || null,
          customer_name: c.customer_name || '',
          customer_address: c.customer_address || '',
          mobile_number: c.mobile_number || '',
          vehicle_no: c.vehicle_no || '',
          challan_number:
            c.challan_number !== null && c.challan_number !== undefined ? String(c.challan_number) : '',
          labour: Boolean(c.labour),
          oil_cleaning: Boolean(c.oil_cleaning),
          advance_payment: c.advance_payment && parseFloat(c.advance_payment) > 0 ? String(c.advance_payment) : '',
        });
        if (isReturn) {
          setQuotationSearch('');
        } else if (c.quotation_id) {
          const matched = quotations.find((q) => String(q.id) === String(c.quotation_id));
          setQuotationSearch(matched ? formatQuotationLabel(matched) : String(c.quotation_id));
        } else {
          setQuotationSearch('');
        }

        // Fetch sites for this customer (for both Taken and Return Site Address dropdown)
        if (c.party_id) {
          fetchSitesForParty(c.party_id);
        } else if (c.customer_name) {
          const p = partiesMap[c.customer_name.trim().toLowerCase()];
          if (p?.id) {
            fetchSitesForParty(p.id);
          } else {
            fetch(`/api/parties?search=${encodeURIComponent(c.customer_name.trim())}`)
              .then((res) => res.json())
              .then((pData) => {
                if (pData.success && Array.isArray(pData.parties)) {
                  const matched = pData.parties.find(
                    (party) => party.party_name?.trim().toLowerCase() === c.customer_name.trim().toLowerCase()
                  );
                  if (matched?.id) {
                    fetchSitesForParty(matched.id);
                  }
                }
              })
              .catch(console.error);
          }
        }

        if (isReturn) {
          fetchReturnableMaterials(
            { partyId: c.party_id || null, customerName: c.customer_name || '', siteId: c.site_id || null },
            c.id,
            c.items
          );
        } else if (Array.isArray(c.items) && c.items.length > 0) {
          setItems(
            c.items.map((it) => {
              const itemIssueDate = toDateTimeLocalValue(it.issue_date);
              return {
                id: it.id || Date.now() + Math.random(),
                material_id: String(it.material_id),
                material_name: it.material_name || '',
                qty: String(it.qty || 0),
                remarks: it.remarks || '',
                issue_date: itemIssueDate || dateVal || '',
              };
            })
          );
        } else {
          setItems([createEmptyItem(dateVal)]);
        }
      } else {
        showToast(data.message || 'Failed to load challan details.', 'error');
      }
    } catch (err) {
      console.error('Error opening edit challan:', err);
      showToast('Network error while loading challan details.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // ==========================================
  // ACTION: SUBMIT EDIT CHALLAN
  // Synchronizes advance payment with payments table for Taken
  // ==========================================
  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!validateForm() || !activeChallan) {
      if (!validateForm()) {
        showToast('Please fix the errors in the form before updating.', 'error');
      }
      return;
    }

    setSubmitting(true);
    try {
      const isReturn = form.challan_type === 'Return';
      let finalSiteId = form.site_id ? Number(form.site_id) : null;
      if (!finalSiteId && form.site_address && sitesList.length > 0) {
        const found = sitesList.find(
          (s) => s.formattedAddress && s.formattedAddress.toLowerCase() === form.site_address.trim().toLowerCase()
        );
        if (found) finalSiteId = found.id;
      }
      if (!finalSiteId && form.site_address && sites.length > 0) {
        const found = sites.find(
          (s) => formatSiteAddress(s).toLowerCase() === form.site_address.trim().toLowerCase()
        );
        if (found) finalSiteId = found.id;
      }

      const parsedChallanNumber = parseOptionalChallanNumber(form.challan_number);
      const payload = {
        challan_type: form.challan_type === 'Return' ? 'Return' : 'Taken',
        customer_name: form.customer_name.trim(),
        site_id: finalSiteId,
        quotation_id: form.quotation_id ? Number(form.quotation_id) : null,
        customer_address: form.customer_address ? form.customer_address.trim() : null,
        mobile_number: form.mobile_number ? form.mobile_number.trim() : null,
        vehicle_no: form.vehicle_no ? form.vehicle_no.trim() : null,
        challan_number: parsedChallanNumber.valid ? parsedChallanNumber.value : null,
        labour: Boolean(form.labour),
        oil_cleaning: Boolean(form.oil_cleaning),
        advance_payment: isReturn ? 0 : (parseFloat(form.advance_payment) || 0),
        date_and_time: form.date_and_time ? toMySqlDateTime(form.date_and_time) : null,
        items: isReturn
          ? buildReturnPayloadItems(items)
          : items.map((it) => ({
              material_id: Number(it.material_id),
              qty: parseInt(it.qty, 10) || 0,
              remarks: it.remarks ? it.remarks.trim() : null,
              issue_date: form.date_and_time
                ? toMySqlDateTime(it.issue_date || form.date_and_time)
                : (it.issue_date ? toMySqlDateTime(it.issue_date) : null),
            })),
      };

      const res = await fetch(`/api/challans/${activeChallan.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        if (data.code === 'DUPLICATE_CHALLAN_NUMBER' || res.status === 409) {
          setFormErrors((prev) => ({
            ...prev,
            challan_number: data.message || 'Challan Number already exists.',
          }));
        }
        showToast(data.message || 'Failed to update challan.', 'error');
        return;
      }

      setIsEditOpen(false);
      showToast(`Challan ${activeChallan.id} updated successfully!`, 'success');
      await fetchChallans();
    } catch (err) {
      console.error('Error updating challan:', err);
      showToast('Network error while updating challan.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // ==========================================
  // ACTION: VIEW CHALLAN
  // ==========================================
  const handleOpenView = async (challan) => {
    setActiveChallan(challan);
    setIsViewOpen(true);
    setViewLoading(true);

    try {
      const res = await fetch(`/api/challans/${challan.id}`);
      const data = await res.json();
      if (data.success && data.challan) {
        setActiveChallan(data.challan);
      }
    } catch (err) {
      console.error('Error viewing challan:', err);
    } finally {
      setViewLoading(false);
    }
  };

  // ==========================================
  // ACTION: DELETE CHALLAN
  // ==========================================
  const handleOpenDelete = (challan) => {
    if (!canDelete) return;
    setActiveChallan(challan);
    setIsDeleteOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!activeChallan) return;

    setSubmitting(true);
    try {
      const res = await fetch(`/api/challans/${activeChallan.id}`, {
        method: 'DELETE',
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast(data.message || 'Failed to delete challan.', 'error');
        return;
      }

      setIsDeleteOpen(false);
      showToast(`Challan ${activeChallan.id} deleted successfully.`, 'success');
      await fetchChallans();
    } catch (err) {
      console.error('Error deleting challan:', err);
      showToast('Network error while deleting challan.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // ==========================================
  // RENDER
  // ==========================================
  return (
    <div className="ps-management-container">
      {/* Toast Notification */}
      <ToastNotification notification={notification} onClose={() => setNotification(null)} />

      {/* Main Challan Section */}
      <section className="ps-table-section" aria-labelledby="challans-heading">
        <div className="ps-section-top-block" style={{ gap: 10 }}>
          <div className="saas-page-header">
            <div className="saas-page-header-left">
              <div className="ps-title-row">
                <div className="ps-icon-badge" style={{ background: '#eff6ff', color: '#1d63eb' }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
                    <rect x="8" y="2" width="8" height="4" rx="1" ry="1" />
                    <path d="M9 14l2 2 4-4" />
                  </svg>
                </div>
                <h2 id="challans-heading" className="ps-section-title">
                  <span>Challans</span>
                  <span className="saas-count-pill">{challans.length}</span>
                </h2>
              </div>

              <p className="ps-instruction-text">
                Manage delivery challans, track site materials, vehicle numbers, and automatic advance payments.
              </p>
            </div>

            {canCreate && (
              <button
                type="button"
                className="btn-primary ps-action-btn"
                onClick={handleOpenCreate}
                id="create-challan-btn"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                <span>Create Challan</span>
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
                placeholder="Search Challans (Challan Number, Customer Name, Site, Vehicle Number)..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search Challans"
                id="challans-search-input"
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

        {/* Challans Table Card */}
        <div className="ps-fixed-table-card">
          {loading ? (
            <div className="um-loading-state">
              <div className="spinner spinner-primary" style={{ width: 28, height: 28 }} />
              <span>Loading challans...</span>
            </div>
          ) : filteredChallans.length === 0 ? (
            <div className="um-empty-state">
              <div className="um-empty-icon-wrap">
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
                  <rect x="8" y="2" width="8" height="4" rx="1" ry="1" />
                  <path d="M9 14l2 2 4-4" />
                </svg>
              </div>
              <h3 className="um-empty-title">
                {search ? 'No challans match your search' : 'No challans created yet'}
              </h3>
              <p className="um-empty-desc">
                {search
                  ? `No challan records found matching "${search}". Try searching by customer, site, vehicle, or challan number.`
                  : 'Start by creating your first delivery challan using the "Create Challan" button above.'}
              </p>
              {!search && canCreate && (
                <button type="button" className="btn-primary" onClick={handleOpenCreate}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                  <span>Create Your First Challan</span>
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="saas-desktop-table-wrap">
                <div className="ps-table-scroll-container">
                  <table className="um-table" id="challans-data-table">
                    <thead>
                      <tr>
                        <th style={{ width: 120 }}>Challan Number</th>
                        <th style={{ width: 115 }}>Challan Type</th>
                        <th style={{ width: 160 }}>Date &amp; Time</th>
                        <th>Customer Name</th>
                        <th>Site</th>
                        <th style={{ width: 130 }}>Vehicle Number</th>
                        <th style={{ textAlign: 'right', width: 150 }}>Advance Payment</th>
                        <th style={{ textAlign: 'right', width: 130 }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedChallans.map((c) => (
                        <tr key={c.id} className="ps-table-row" id={`challan-row-${c.id}`}>
                          {/* Challan Number */}
                          <td>
                            {c.challan_number !== null &&
                            c.challan_number !== undefined &&
                            String(c.challan_number).trim() !== '' ? (
                              <span className="challan-number-badge">
                                {c.challan_number}
                              </span>
                            ) : (
                              <span className="text-muted" style={{ fontWeight: 600 }}>-</span>
                            )}
                          </td>

                          {/* Challan Type */}
                          <td>
                            {c.challan_type === 'Return' ? (
                              <span style={{ fontSize: '0.75rem', fontWeight: 700, padding: '3px 8px', borderRadius: 9999, background: '#fef3c7', color: '#b45309', border: '1px solid #fde68a', display: 'inline-block', whiteSpace: 'nowrap' }}>
                                Return
                              </span>
                            ) : (
                              <span style={{ fontSize: '0.75rem', fontWeight: 600, padding: '3px 8px', borderRadius: 9999, background: '#ecfdf5', color: '#059669', border: '1px solid #a7f3d0', display: 'inline-block', whiteSpace: 'nowrap' }}>
                                Taken
                              </span>
                            )}
                          </td>

                          {/* Date & Time */}
                          <td>
                            <span className="ps-info-text" style={{ fontSize: '0.84rem' }}>
                              {formatDateTime(c.date_and_time)}
                            </span>
                          </td>

                          {/* Customer Name */}
                          <td>
                            <div className="ps-name-cell">
                              <span className="ps-party-name" style={{ fontWeight: 600 }}>
                                {c.customer_name}
                              </span>
                              {c.items_count !== undefined && (
                                <span className="ps-tag tag-unregistered" style={{ alignSelf: 'flex-start', fontSize: '0.72rem' }}>
                                  {c.items_count} Item{c.items_count === 1 ? '' : 's'}
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Site */}
                          <td>
                            <span className="ps-place-text" style={{ maxWidth: 220, display: 'inline-block' }}>
                              {formatSiteAddress(c) || <span className="text-muted">—</span>}
                            </span>
                          </td>

                          {/* Vehicle Number */}
                          <td>
                            <span className="ps-info-text" style={{ fontWeight: 500 }}>
                              {c.vehicle_no ? (
                                <span style={{ background: '#f8fafc', padding: '2px 6px', borderRadius: 4, border: '1px solid #e2e8f0', fontSize: '0.82rem' }}>
                                  {c.vehicle_no}
                                </span>
                              ) : (
                                <span className="text-muted">—</span>
                              )}
                            </span>
                          </td>

                          {/* Advance Payment */}
                          <td style={{ textAlign: 'right' }}>
                            {c.challan_type === 'Return' ? (
                              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}>
                                <span style={{ fontSize: '0.8rem', color: '#64748b' }}>—</span>
                                <span style={{ fontSize: '0.7rem', color: '#64748b' }}>
                                  Return Challan
                                </span>
                              </div>
                            ) : (
                              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}>
                                <span style={{ fontWeight: 700, color: 'var(--slate-800)', fontFamily: 'monospace, var(--font-sans)' }}>
                                  {formatCurrency(c.advance_payment || 0)}
                                </span>
                                {c.payment_id && (
                                  <span style={{ fontSize: '0.7rem', color: '#059669', background: '#ecfdf5', padding: '1px 5px', borderRadius: 4, border: '1px solid #a7f3d0' }}>
                                    Payment {c.payment_id}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>

                          {/* Actions: View, Edit, Delete */}
                          <td style={{ textAlign: 'right' }}>
                            <div className="um-actions-cell" style={{ justifyContent: 'flex-end', gap: '6px' }}>
                              <button
                                type="button"
                                className="um-action-btn view-btn"
                                title={`View Challan ${c.id}`}
                                onClick={() => handleOpenView(c)}
                                id={`view-challan-${c.id}`}
                                aria-label={`View Challan ${c.id}`}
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
                                  title={`Edit Challan ${c.id}`}
                                  onClick={() => handleOpenEdit(c)}
                                  id={`edit-challan-${c.id}`}
                                  aria-label={`Edit Challan ${c.id}`}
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
                                  title={`Delete Challan ${c.id}`}
                                  onClick={() => handleOpenDelete(c)}
                                  id={`delete-challan-${c.id}`}
                                  aria-label={`Delete Challan ${c.id}`}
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
                {paginatedChallans.map((c) => {
                  const hasChallanNo =
                    c.challan_number !== null &&
                    c.challan_number !== undefined &&
                    String(c.challan_number).trim() !== '';
                  const siteText = formatSiteAddress(c);
                  return (
                    <div key={`mobile-challan-${c.id}`} className="saas-mobile-card">
                      <div className="saas-mobile-card-top">
                        <span className="saas-mobile-id-badge">
                          # {hasChallanNo ? c.challan_number : '-'}
                        </span>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          {c.challan_type === 'Return' ? (
                            <span style={{ fontSize: '0.73rem', fontWeight: 700, padding: '2px 9px', borderRadius: 9999, background: '#fef3c7', color: '#b45309', border: '1px solid #fde68a' }}>
                              Return
                            </span>
                          ) : (
                            <span style={{ fontSize: '0.73rem', fontWeight: 700, padding: '2px 9px', borderRadius: 9999, background: '#ecfdf5', color: '#059669', border: '1px solid #a7f3d0' }}>
                              Taken
                            </span>
                          )}

                          <div className="saas-mobile-card-actions">
                            <button
                              type="button"
                              className="um-action-btn view-btn"
                              title={`View Challan ${c.id}`}
                              onClick={() => handleOpenView(c)}
                              aria-label={`View Challan ${c.id}`}
                            >
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                                <circle cx="12" cy="12" r="3" />
                              </svg>
                            </button>
                            {canEdit && (
                              <button
                                type="button"
                                className="um-action-btn edit-btn"
                                title={`Edit Challan ${c.id}`}
                                onClick={() => handleOpenEdit(c)}
                                aria-label={`Edit Challan ${c.id}`}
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
                                title={`Delete Challan ${c.id}`}
                                onClick={() => handleOpenDelete(c)}
                                aria-label={`Delete Challan ${c.id}`}
                              >
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <polyline points="3 6 5 6 21 6" />
                                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                                </svg>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="saas-mobile-card-lines">
                        <div className="saas-mobile-card-line" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, color: '#0f172a' }}>
                            <svg className="saas-mobile-card-line-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                              <circle cx="12" cy="7" r="4" />
                            </svg>
                            {c.customer_name}
                          </span>
                          {c.items_count !== undefined && (
                            <span className="saas-inline-pill">
                              {c.items_count} Item{c.items_count === 1 ? '' : 's'}
                            </span>
                          )}
                        </div>

                        {siteText && (
                          <div className="saas-mobile-card-line">
                            <svg className="saas-mobile-card-line-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                              <circle cx="12" cy="10" r="3" />
                            </svg>
                            <span>{siteText}</span>
                          </div>
                        )}

                        <div className="saas-mobile-card-footer">
                          <span className="saas-mobile-card-line" style={{ fontSize: '0.78rem', color: '#64748b' }}>
                            <svg className="saas-mobile-card-line-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                              <line x1="16" y1="2" x2="16" y2="6" />
                              <line x1="8" y1="2" x2="8" y2="6" />
                              <line x1="3" y1="10" x2="21" y2="10" />
                            </svg>
                            {formatDateTime(c.date_and_time)}
                          </span>

                          <span className="saas-mobile-amount">
                            {c.challan_type === 'Return'
                              ? 'Return'
                              : formatCurrency(c.advance_payment || 0)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <TablePaginationBar
                totalItems={filteredChallans.length}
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
      {/* MODAL: CREATE / EDIT CHALLAN FORM          */}
      {/* ========================================== */}
      {(isCreateOpen || isEditOpen) && (
        <div
          className="um-modal-backdrop"
          onClick={() => !submitting && (isCreateOpen ? setIsCreateOpen(false) : setIsEditOpen(false))}
        >
          <div
            className="um-modal-dialog modal-challan"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="challan-modal-title"
          >
            {/* Modal Header */}
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
                    <rect x="8" y="2" width="8" height="4" rx="1" ry="1" />
                    <path d="M9 14l2 2 4-4" />
                  </svg>
                </div>
                <div>
                  <h3 id="challan-modal-title" className="um-modal-title">
                    {isEditOpen ? `Edit Challan ${form.id}` : 'Create New Challan'}
                  </h3>
                  <p className="um-modal-subtitle">
                    {isEditOpen
                      ? 'Update site delivery details, vehicle, charges, and material items'
                      : 'Fill in delivery challan details, add material items, and record advance payment'}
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

                {/* Top Meta Bar: Challan Number, Date/Time & Challan Type */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                    gap: 14,
                    marginBottom: 16,
                    background: '#f8fafc',
                    padding: '12px 16px',
                    borderRadius: 10,
                    border: '1px solid #e2e8f0',
                  }}
                >
                  {/* Challan Number */}
                  <div className="um-form-group" style={{ marginBottom: 0 }}>
                    <label className="um-form-label" style={{ fontSize: '0.8rem', color: '#64748b' }}>
                      Challan Number
                      <span className="optional-badge">
                        {isEditOpen ? 'Assigned' : 'Auto-generated'}
                      </span>
                    </label>
                    <input
                      type="text"
                      className="um-form-input no-icon"
                      value={isEditOpen ? form.id : 'Auto-generated'}
                      readOnly
                      disabled
                      style={{
                        background: '#ffffff',
                        color: '#0369a1',
                        height: 38,
                        fontSize: '0.9rem',
                        fontWeight: 700,
                      }}
                    />
                  </div>

                  {/* Date & Time */}
                  <div className="um-form-group" style={{ marginBottom: 0 }}>
                    <label className="um-form-label" style={{ fontSize: '0.8rem', color: '#64748b' }}>
                      Date &amp; Time
                      <span className="optional-badge">Optional</span>
                    </label>
                    <input
                      type="datetime-local"
                      className="um-form-input no-icon"
                      value={form.date_and_time || ''}
                      onChange={(e) => {
                        const newDt = e.target.value;
                        setForm((prev) => ({ ...prev, date_and_time: newDt }));
                        if (form.challan_type !== 'Return') {
                          setItems((prevItems) =>
                            (prevItems || []).map((it) => ({
                              ...it,
                              issue_date: newDt,
                            }))
                          );
                        }
                      }}
                      style={{ background: '#ffffff', height: 38, fontSize: '0.88rem' }}
                    />
                  </div>

                  {/* Challan Type dropdown immediately after Date & Time */}
                  <div className="um-form-group" style={{ marginBottom: 0 }}>
                    <label className="um-form-label" style={{ fontSize: '0.8rem', color: '#64748b' }}>
                      Challan Type
                      <span className="required-badge">* Required</span>
                    </label>
                    <select
                      className="um-form-input no-icon"
                      value={form.challan_type || 'Taken'}
                      onChange={(e) => handleChallanTypeChange(e.target.value)}
                      disabled={isEditOpen}
                      style={{
                        background: '#ffffff',
                        height: 38,
                        fontSize: '0.88rem',
                        fontWeight: 600,
                        color: form.challan_type === 'Return' ? '#b45309' : '#0369a1',
                      }}
                    >
                      <option value="Taken">Taken</option>
                      <option value="Return">Return</option>
                    </select>
                  </div>
                </div>

                    {/* Row 1: Customer Name (Searchable Combobox) & Quotation Number (Optional) */}
                    <div className="um-form-grid-2" style={{ gap: 14, marginBottom: 14 }}>
                      {/* Customer Name Combobox */}
                      <div className="um-form-group combobox-container" ref={comboboxRef} style={{ position: 'relative' }}>
                        <label className="um-form-label" htmlFor="challan-customer-name-input">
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
                            id="challan-customer-name-input"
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
                                    party_id: null,
                                    customer_name: '',
                                    customer_address: '',
                                    mobile_number: '',
                                    site_address: '',
                                    site_id: null,
                                  }));
                                  setSitesList([]);
                                  if (form.challan_type === 'Return') {
                                    setItems([]);
                                    setReturnableMaterialsError(null);
                                  }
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

                      {/* Quotation Number Combobox (Optional) */}
                      <div className="um-form-group combobox-container" ref={quotationComboboxRef} style={{ position: 'relative' }}>
                        <label
                          className="um-form-label"
                          htmlFor="challan-quotation-number-input"
                          style={{
                            color: (isEditOpen || form.challan_type === 'Return') ? '#64748b' : undefined,
                          }}
                        >
                          Quotation Number
                          <span
                            className="optional-badge"
                            style={{
                              opacity: (isEditOpen || form.challan_type === 'Return') ? 0.7 : 1,
                            }}
                          >
                            {isEditOpen ? (form.quotation_id ? 'Assigned' : 'None') : (form.challan_type === 'Return' ? 'Disabled' : 'Optional')}
                          </span>
                          {quotationFetching && (
                            <span style={{ fontSize: '0.74rem', color: '#0284c7', marginLeft: 8, fontWeight: 500, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <span className="spinner spinner-primary" style={{ width: 11, height: 11, borderWidth: 1.5 }} />
                              Fetching quotation items...
                            </span>
                          )}
                        </label>

                        <div style={{ position: 'relative', width: '100%', display: 'flex', alignItems: 'center' }}>
                          <input
                            id="challan-quotation-number-input"
                            type="text"
                            role="combobox"
                            aria-autocomplete="list"
                            aria-expanded={!isEditOpen && form.challan_type !== 'Return' && quotationComboboxOpen}
                            aria-haspopup="listbox"
                            autoComplete="off"
                            className="um-form-input no-icon"
                            style={{
                              paddingRight: !isEditOpen && form.challan_type !== 'Return' && (form.quotation_id || quotationSearch) ? '60px' : '36px',
                              background: (isEditOpen || form.challan_type === 'Return') ? '#f8fafc' : '#ffffff',
                              cursor: (isEditOpen || form.challan_type === 'Return') ? 'not-allowed' : (quotationFetching ? 'not-allowed' : 'text'),
                              color: isEditOpen ? (form.quotation_id ? '#0369a1' : '#64748b') : (form.challan_type === 'Return' ? '#94a3b8' : undefined),
                              fontWeight: isEditOpen && form.quotation_id ? 600 : undefined,
                              borderColor: (isEditOpen || form.challan_type === 'Return') ? '#e2e8f0' : undefined,
                            }}
                            placeholder={
                              isEditOpen
                                ? (form.quotation_id ? "" : "None (Standalone Challan)")
                                : (form.challan_type === 'Return'
                                    ? "Not applicable for Return Challan"
                                    : (quotationFetching ? "Fetching quotation..." : "Search quotation number or customer (or None)..."))
                            }
                            value={form.challan_type === 'Return' ? '' : quotationSearch}
                            onChange={handleQuotationSearchChange}
                            onFocus={() => {
                              if (isEditOpen || form.challan_type === 'Return') return;
                              setQuotationComboboxOpen(true);
                              setQuotationHighlightedIndex(-1);
                            }}
                            onBlur={handleQuotationBlur}
                            onKeyDown={handleQuotationKeyDown}
                            disabled={isEditOpen || form.challan_type === 'Return' || quotationFetching}
                          />

                          <div style={{ position: 'absolute', right: '8px', display: 'flex', alignItems: 'center', gap: '2px' }}>
                            {!isEditOpen && form.challan_type !== 'Return' && (form.quotation_id || quotationSearch) && !quotationFetching && (
                              <button
                                type="button"
                                className="combobox-clear-btn"
                                title="Clear quotation selection (switch to None)"
                                aria-label="Clear quotation selection"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  handleSelectQuotationOption('');
                                  setQuotationComboboxOpen(true);
                                  setQuotationHighlightedIndex(0);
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
                              title={
                                isEditOpen
                                  ? "Quotation Number cannot be changed after Challan creation"
                                  : (form.challan_type === 'Return'
                                      ? "Disabled for Return Challan"
                                      : (quotationComboboxOpen ? "Close list" : "Open quotation list"))
                              }
                              aria-label={
                                isEditOpen
                                  ? "Quotation Number cannot be changed after Challan creation"
                                  : (form.challan_type === 'Return'
                                      ? "Disabled for Return Challan"
                                      : (quotationComboboxOpen ? "Close list" : "Open quotation list"))
                              }
                              tabIndex={-1}
                              disabled={isEditOpen || form.challan_type === 'Return' || quotationFetching}
                              onMouseDown={(e) => {
                                e.preventDefault();
                                if (!isEditOpen && form.challan_type !== 'Return' && !quotationFetching) {
                                  setQuotationComboboxOpen((prev) => !prev);
                                }
                              }}
                              style={{
                                background: 'transparent',
                                border: 'none',
                                cursor: (isEditOpen || form.challan_type === 'Return' || quotationFetching) ? 'not-allowed' : 'pointer',
                                opacity: (isEditOpen || form.challan_type === 'Return') ? 0.45 : 1,
                                padding: '4px',
                                color: (isEditOpen || form.challan_type === 'Return') ? '#94a3b8' : '#64748b',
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
                                  transform: !isEditOpen && form.challan_type !== 'Return' && quotationComboboxOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                                  transition: 'transform 0.15s ease',
                                }}
                              >
                                <polyline points="6 9 12 15 18 9" />
                              </svg>
                            </button>
                          </div>
                        </div>

                        {/* Dropdown Options List */}
                        {!isEditOpen && form.challan_type !== 'Return' && quotationComboboxOpen && (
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
                            {/* Option: None */}
                            {(!quotationSearch.trim() || 'none'.includes(quotationSearch.trim().toLowerCase())) && (
                              <div
                                role="option"
                                aria-selected={!form.quotation_id}
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  handleSelectQuotationOption('');
                                }}
                                onMouseEnter={() => setQuotationHighlightedIndex(0)}
                                style={{
                                  padding: '8px 14px',
                                  fontSize: '0.86rem',
                                  color: !form.quotation_id ? '#1d4ed8' : '#334155',
                                  fontWeight: !form.quotation_id ? 600 : 400,
                                  background: quotationHighlightedIndex === 0 ? '#f1f5f9' : !form.quotation_id ? '#eff6ff' : 'transparent',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  borderBottom: '1px solid #f1f5f9',
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <span style={{ fontWeight: 600 }}>None</span>
                                  <span style={{ fontSize: '0.78rem', color: '#94a3b8' }}>(Standalone Challan)</span>
                                </div>
                                {!form.quotation_id && (
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                    <polyline points="20 6 9 17 4 12" />
                                  </svg>
                                )}
                              </div>
                            )}

                            {/* Filtered Quotations */}
                            {filteredQuotations.length > 0 ? (
                              filteredQuotations.map((q, idx) => {
                                const isSelected = String(form.quotation_id) === String(q.id);
                                const showNone = !quotationSearch.trim() || 'none'.includes(quotationSearch.trim().toLowerCase());
                                const itemIndex = showNone ? idx + 1 : idx;
                                const isHighlighted = itemIndex === quotationHighlightedIndex;

                                return (
                                  <div
                                    key={q.id}
                                    role="option"
                                    aria-selected={isSelected}
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      handleSelectQuotationOption(String(q.id));
                                    }}
                                    onMouseEnter={() => setQuotationHighlightedIndex(itemIndex)}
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
                                    <div>
                                      <span style={{ fontWeight: 600, color: '#0f172a' }}>{q.id}</span>
                                      <span style={{ color: '#475569', marginLeft: 6 }}>— {q.customer_name}</span>
                                      {q.project_name && (
                                        <span style={{ color: '#64748b', fontSize: '0.8rem', marginLeft: 6 }}>
                                          ({q.project_name})
                                        </span>
                                      )}
                                    </div>
                                    {isSelected && (
                                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                        <polyline points="20 6 9 17 4 12" />
                                      </svg>
                                    )}
                                  </div>
                                );
                              })
                            ) : (
                              (!quotationSearch.trim() || !'none'.includes(quotationSearch.trim().toLowerCase())) && (
                                <div style={{ padding: '12px 14px', textAlign: 'center', color: '#64748b', fontSize: '0.84rem' }}>
                                  No matching quotations found
                                </div>
                              )
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Row 2: Customer Address & Mobile Number */}
                    <div className="um-form-grid-2" style={{ gap: 14, marginBottom: 14 }}>
                      {/* Customer Address */}
                      <div className="um-form-group">
                        <label className="um-form-label">
                          Customer Address
                          <span className="optional-badge">Read-only</span>
                        </label>
                        <textarea
                          className="um-form-input no-icon"
                          style={{
                            height: 68,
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

                      {/* Mobile Number */}
                      <div className="um-form-group">
                        <label className="um-form-label">
                          Mobile Number
                          <span className="optional-badge">Optional</span>
                        </label>
                        <input
                          type="text"
                          className="um-form-input no-icon"
                          placeholder="e.g. 9876543210"
                          value={form.mobile_number}
                          onChange={(e) => setForm({ ...form, mobile_number: e.target.value })}
                          maxLength={15}
                        />
                      </div>
                    </div>

                    {/* Row 3: Site Address, Vehicle Number & Challan Number */}
                    <div className="um-form-grid-2" style={{ gap: 14, marginBottom: 18 }}>
                      {/* Site Address Combobox (Directly Below Customer Address) */}
                      <div className="um-form-group combobox-container" ref={siteComboboxRef} style={{ position: 'relative' }}>
                        <label className="um-form-label" htmlFor="challan-site-address-input">
                          Site Address
                          {form.challan_type === 'Return' ? (
                            <span className="optional-badge">Optional</span>
                          ) : (
                            <span className="required-badge">* Required</span>
                          )}
                          {sitesLoading && (
                              <span style={{ fontSize: '0.74rem', color: '#0284c7', marginLeft: 8, fontWeight: 500, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <span className="spinner spinner-primary" style={{ width: 11, height: 11, borderWidth: 1.5 }} />
                                Loading sites...
                              </span>
                            )}
                          </label>

                          <div style={{ position: 'relative', width: '100%', display: 'flex', alignItems: 'center' }}>
                            <input
                              id="challan-site-address-input"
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
                                    if (form.challan_type === 'Return') {
                                      fetchReturnableMaterials(
                                        { partyId: form.party_id, customerName: form.customer_name },
                                        isEditOpen && activeChallan?.challan_type === 'Return' ? activeChallan.id : null,
                                        isEditOpen && activeChallan?.challan_type === 'Return' ? activeChallan.items : null
                                      );
                                    }
                                  }}
                                  onClick={(e) => {
                                    e.preventDefault();
                                    setForm((prev) => ({ ...prev, site_address: '', site_id: null }));
                                    setSiteComboboxOpen(true);
                                    setSiteHighlightedIndex(-1);
                                    if (form.challan_type === 'Return') {
                                      fetchReturnableMaterials(
                                        { partyId: form.party_id, customerName: form.customer_name },
                                        isEditOpen && activeChallan?.challan_type === 'Return' ? activeChallan.id : null,
                                        isEditOpen && activeChallan?.challan_type === 'Return' ? activeChallan.items : null
                                      );
                                    }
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

                      {/* Vehicle Number */}
                      <div className="um-form-group">
                        <label className="um-form-label" htmlFor="challan-vehicle-no-input">
                          Vehicle Number
                          <span className="optional-badge">Optional</span>
                        </label>
                        <input
                          id="challan-vehicle-no-input"
                          type="text"
                          className="um-form-input no-icon"
                          placeholder=""
                          value={form.vehicle_no}
                          onChange={(e) => setForm({ ...form, vehicle_no: e.target.value })}
                          maxLength={30}
                        />
                      </div>

                      {/* Challan Number */}
                      <div className="um-form-group">
                        <label className="um-form-label" htmlFor="challan-number-input">
                          Challan Number
                          <span className="optional-badge">Optional</span>
                        </label>
                        <input
                          id="challan-number-input"
                          type="number"
                          step="1"
                          min="0"
                          className={`um-form-input no-icon ${formErrors.challan_number ? 'has-error' : ''}`}
                          placeholder="Enter challan number..."
                          value={form.challan_number}
                          onKeyDown={(e) => {
                            if (['.', 'e', 'E', '+', '-'].includes(e.key)) {
                              e.preventDefault();
                            }
                          }}
                          onChange={(e) => {
                            const digitsOnly = e.target.value.replace(/[^0-9]/g, '');
                            setForm((prev) => ({ ...prev, challan_number: digitsOnly }));
                            if (formErrors.challan_number) {
                              setFormErrors((prev) => ({ ...prev, challan_number: null }));
                            }
                          }}
                        />
                        {formErrors.challan_number && (
                          <span className="um-input-error">{formErrors.challan_number}</span>
                        )}
                      </div>
                    </div>

                    {/* Material Items Section: Return Mode vs Taken Mode */}
                    {form.challan_type === 'Return' ? (
                      <div className="quotation-items-container" style={{ marginBottom: 18, flexShrink: 0 }}>
                        <div className="quotation-items-header">
                          <div className="quotation-items-title">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="9 14 4 9 9 4" />
                              <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
                            </svg>
                            <span>Return Material Items {items.length > 0 ? `(${items.length})` : ''}</span>
                          </div>

                          {returnableMaterialsLoading && (
                            <span style={{ fontSize: '0.78rem', color: '#0284c7', fontWeight: 500, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                              <div className="spinner spinner-primary" style={{ width: 12, height: 12, borderWidth: 1.5 }} />
                              Retrieving previous challans & calculating balance...
                            </span>
                          )}
                        </div>

                        {formErrors.items && (
                          <div style={{ padding: '8px 14px', background: '#fef2f2', borderBottom: '1px solid #fecaca', color: '#b91c1c', fontSize: '0.82rem', fontWeight: 500 }}>
                            {formErrors.items}
                          </div>
                        )}

                        <div className="quotation-items-table-wrap" style={{ minHeight: '140px', overflowX: 'auto', overflowY: 'auto', maxHeight: '420px', width: '100%' }}>
                          {!form.customer_name?.trim() ? (
                            <div style={{ padding: '36px 16px', textAlign: 'center', color: '#64748b', fontSize: '0.88rem' }}>
                              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ margin: '0 auto 10px', display: 'block' }}>
                                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                                <circle cx="12" cy="7" r="4" />
                              </svg>
                              <div style={{ fontWeight: 600, color: '#334155', marginBottom: 4 }}>Select a Customer Name to Load Returnable Materials</div>
                              <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
                                Historical Taken and Return challans for the selected customer will be retrieved automatically to compute outstanding balances.
                              </div>
                            </div>
                          ) : returnableMaterialsLoading ? (
                            <div style={{ padding: '36px 16px', textAlign: 'center', color: '#64748b', fontSize: '0.88rem' }}>
                              <div className="spinner spinner-primary" style={{ margin: '0 auto 10px', width: 24, height: 24 }} />
                              <div style={{ fontWeight: 600, color: '#334155' }}>Retrieving historical challans...</div>
                              <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: 4 }}>Calculating material balances (Total Taken - Total Returned).</div>
                            </div>
                          ) : items.length === 0 ? (
                            <div style={{ padding: '36px 16px', textAlign: 'center', color: '#64748b', fontSize: '0.88rem' }}>
                              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ margin: '0 auto 10px', display: 'block' }}>
                                <circle cx="12" cy="12" r="10" />
                                <line x1="8" y1="12" x2="16" y2="12" />
                              </svg>
                              <div style={{ fontWeight: 600, color: '#334155', marginBottom: 4 }}>No Returnable Materials Found</div>
                              <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
                                This customer currently has no outstanding materials with a positive balance available for return.
                              </div>
                            </div>
                          ) : (
                            <table className="quotation-items-table" style={{ width: '100%', minWidth: '810px', borderCollapse: 'collapse' }}>
                              <thead>
                                <tr>
                                  <th style={{ width: 44, textAlign: 'center' }}>#</th>
                                  <th style={{ minWidth: 200 }}>Material</th>
                                  <th style={{ width: 110, textAlign: 'center' }}>Taken Qty</th>
                                  <th style={{ width: 110, textAlign: 'center' }}>Return Qty</th>
                                  <th style={{ width: 110, textAlign: 'center' }}>Scrap Qty</th>
                                  <th style={{ width: 110, textAlign: 'center' }}>Excess Qty</th>
                                  <th style={{ minWidth: 160 }}>Remarks</th>
                                </tr>
                              </thead>
                              <tbody>
                                {items.map((it, idx) => {
                                  const hasTakenQty =
                                    it.taken_qty !== null &&
                                    it.taken_qty !== undefined &&
                                    String(it.taken_qty).trim() !== '';
                                  const hasExcessQty =
                                    it.excess_qty !== null &&
                                    it.excess_qty !== undefined &&
                                    String(it.excess_qty).trim() !== '';
                                  const takenQty = Number(it.taken_qty) || 0;
                                  const returnQtyNum = parseInt(it.return_qty, 10) || 0;
                                  const scrapQtyNum = parseInt(it.scrap_qty, 10) || 0;
                                  const excessQtyNum = hasExcessQty ? getItemExcessQty(it) : 0;
                                  const isReturnInvalid =
                                    it.return_qty !== null &&
                                    it.return_qty !== undefined &&
                                    String(it.return_qty).trim() !== '' &&
                                    (isNaN(parseInt(it.return_qty, 10)) || parseInt(it.return_qty, 10) < 0);
                                  const isScrapOver = scrapQtyNum > returnQtyNum || scrapQtyNum < 0;

                                  return (
                                    <tr key={it.material_id || idx}>
                                      {/* S.No */}
                                      <td style={{ textAlign: 'center', color: '#64748b', fontWeight: 600 }}>
                                        {idx + 1}
                                      </td>

                                      {/* Material */}
                                      <td>
                                        <div style={{ fontWeight: 600, color: '#1e293b' }}>
                                          {it.material_name}
                                        </div>
                                      </td>

                                      {/* Taken Qty (Read-Only Outstanding Balance) */}
                                      <td>
                                        <input
                                          type="text"
                                          readOnly
                                          tabIndex={-1}
                                          className="quotation-table-input"
                                          style={{
                                            textAlign: 'center',
                                            fontWeight: 700,
                                            backgroundColor: '#f1f5f9',
                                            color: '#0369a1',
                                            cursor: 'default',
                                            border: '1px solid #cbd5e1',
                                          }}
                                          value={hasTakenQty ? takenQty : ''}
                                          title="Current outstanding balance eligible for return"
                                        />
                                      </td>

                                      {/* Return Qty */}
                                      <td>
                                        <input
                                          type="number"
                                          step="1"
                                          min="0"
                                          className={`quotation-table-input ${isReturnInvalid ? 'has-error' : ''}`}
                                          style={{
                                            textAlign: 'center',
                                            fontWeight: 700,
                                            color: returnQtyNum > 0 ? '#1d4ed8' : '#64748b',
                                            backgroundColor: returnQtyNum > 0 ? '#eff6ff' : '#ffffff',
                                            borderColor: isReturnInvalid ? '#ef4444' : undefined,
                                          }}
                                          placeholder=""
                                          value={it.return_qty ?? ''}
                                          onChange={(e) => {
                                            const rawVal = e.target.value;
                                            const nextRet = rawVal === '' ? null : rawVal;
                                            setItems((prev) => {
                                              const next = [...prev];
                                              const cur = next[idx];
                                              const newExcess =
                                                nextRet === null
                                                  ? null
                                                  : String(calcExcessQty(nextRet, cur.taken_qty));
                                              next[idx] = {
                                                ...cur,
                                                return_qty: nextRet,
                                                excess_qty: newExcess,
                                              };
                                              return next;
                                            });
                                          }}
                                        />
                                      </td>

                                      {/* Scrap Qty */}
                                      <td>
                                        <input
                                          type="number"
                                          step="1"
                                          min="0"
                                          max={returnQtyNum}
                                          className={`quotation-table-input ${isScrapOver ? 'has-error' : ''}`}
                                          style={{
                                            textAlign: 'center',
                                            fontWeight: 700,
                                            color: scrapQtyNum > 0 ? '#dc2626' : '#64748b',
                                            backgroundColor: scrapQtyNum > 0 ? '#fef2f2' : '#ffffff',
                                            borderColor: isScrapOver ? '#ef4444' : undefined,
                                          }}
                                          placeholder=""
                                          value={it.scrap_qty ?? ''}
                                          onChange={(e) => {
                                            const rawVal = e.target.value;
                                            const nextScrap = rawVal === '' ? null : rawVal;
                                            setItems((prev) => {
                                              const next = [...prev];
                                              next[idx] = { ...next[idx], scrap_qty: nextScrap };
                                              return next;
                                            });
                                          }}
                                        />
                                      </td>

                                      {/* Excess Qty (Auto-calculated: Return Qty - Taken Qty when Return Qty > Taken Qty, else 0) */}
                                      <td>
                                        <input
                                          type="number"
                                          readOnly
                                          disabled
                                          tabIndex={-1}
                                          className="quotation-table-input"
                                          style={{
                                            textAlign: 'center',
                                            fontWeight: 700,
                                            backgroundColor: excessQtyNum > 0 ? '#fffbeb' : '#f1f5f9',
                                            color: excessQtyNum > 0 ? '#d97706' : '#64748b',
                                            cursor: 'not-allowed',
                                            border: '1px solid #cbd5e1',
                                          }}
                                          value={hasExcessQty ? excessQtyNum : ''}
                                          title="Auto-calculated: Return Qty - Taken Qty (when Return Qty exceeds Taken Qty)"
                                        />
                                      </td>

                                      {/* Remarks */}
                                      <td>
                                        <input
                                          type="text"
                                          className="quotation-table-input"
                                          placeholder="Optional note / damage description..."
                                          value={it.remarks || ''}
                                          onChange={(e) => {
                                            const val = e.target.value;
                                            setItems((prev) => {
                                              const next = [...prev];
                                              next[idx] = { ...next[idx], remarks: val };
                                              return next;
                                            });
                                          }}
                                        />
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                              {items.length > 0 && (
                                <tfoot>
                                  <tr style={{ background: '#f8fafc', fontWeight: 700, borderTop: '2px solid #e2e8f0' }}>
                                    <td colSpan={2} style={{ textAlign: 'right', padding: '10px 14px', color: '#475569' }}>
                                      Total:
                                    </td>
                                    <td style={{ textAlign: 'center', padding: '10px 8px', color: '#0369a1', fontFamily: 'monospace', fontSize: '0.92rem' }}>
                                      {items.reduce((sum, it) => sum + (Number(it.taken_qty) || 0), 0)}
                                    </td>
                                    <td style={{ textAlign: 'center', padding: '10px 8px', color: '#1d4ed8', fontFamily: 'monospace', fontSize: '0.95rem' }}>
                                      {items.reduce((sum, it) => sum + (parseInt(it.return_qty, 10) || 0), 0)}
                                    </td>
                                    <td style={{ textAlign: 'center', padding: '10px 8px', color: '#dc2626', fontFamily: 'monospace', fontSize: '0.95rem' }}>
                                      {items.reduce((sum, it) => sum + (parseInt(it.scrap_qty, 10) || 0), 0)}
                                    </td>
                                    <td style={{ textAlign: 'center', padding: '10px 8px', color: '#d97706', fontFamily: 'monospace', fontSize: '0.95rem' }}>
                                      {items.reduce((sum, it) => sum + getItemExcessQty(it), 0)}
                                    </td>
                                    <td></td>
                                  </tr>
                                </tfoot>
                              )}
                            </table>
                          )}
                        </div>
                      </div>
                    ) : (
                      /* Challan Material Items Section */
                      <div className="quotation-items-container" style={{ marginBottom: 18, flexShrink: 0 }}>
                      <div className="quotation-items-header">
                        <div className="quotation-items-title">
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <polygon points="12 2 2 7 12 12 22 7 12 2" />
                            <polyline points="2 17 12 22 22 17" />
                            <polyline points="2 12 12 17 22 12" />
                          </svg>
                          <span>Challan Material Items ({items.length})</span>
                        </div>

                        <button
                          type="button"
                          className="btn-add-item-row"
                          onClick={handleAddItemRow}
                          id="challan-add-item-row-btn"
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <line x1="12" y1="5" x2="12" y2="19" />
                            <line x1="5" y1="12" x2="19" y2="12" />
                          </svg>
                          <span>Add Item</span>
                        </button>
                      </div>

                      <div className="quotation-items-table-wrap" style={{ minHeight: '140px', overflowX: 'auto', overflowY: 'auto', maxHeight: '420px', width: '100%' }}>
                        <table className="quotation-items-table" style={{ width: '100%', minWidth: '680px', borderCollapse: 'collapse' }}>
                          <thead>
                            <tr>
                              <th style={{ width: 44, textAlign: 'center' }}>#</th>
                              <th style={{ minWidth: 220 }}>Material Name *</th>
                              <th style={{ width: 110, textAlign: 'center' }}>Qty *</th>
                              <th style={{ minWidth: 180 }}>Remarks</th>
                              <th style={{ width: 48, textAlign: 'center' }}>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(Array.isArray(items) && items.length > 0 ? items : [createEmptyItem(form.date_and_time)]).map((it, idx) => (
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
                                    style={{ textAlign: 'center', fontWeight: 600 }}
                                    placeholder="Qty"
                                    value={it.qty ?? ''}
                                    onChange={(e) => handleItemChange(idx, 'qty', e.target.value)}
                                    required
                                  />
                                </td>

                                {/* Remarks */}
                                <td>
                                  <AutoResizeTextarea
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
                    </div>
                  )}

                    {/* Additional Services & Payment Fields */}
                    <div style={{ marginTop: 8, marginBottom: 14 }}>
                      <div className="um-form-grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
                        {/* Labour Checkbox */}
                        <div className="um-form-group">
                          <label className="um-form-label" style={{ marginBottom: 6 }}>Labour</label>
                          <label style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 10,
                            minHeight: 42,
                            padding: '8px 14px',
                            background: '#f8fafc',
                            borderRadius: 8,
                            border: '1px solid #e2e8f0',
                            cursor: 'pointer',
                            userSelect: 'none',
                          }}>
                            <input
                              type="checkbox"
                              checked={Boolean(form.labour)}
                              onChange={(e) => setForm({ ...form, labour: e.target.checked })}
                              style={{ width: 18, height: 18, cursor: 'pointer', accentColor: '#2563eb' }}
                            />
                            <span style={{ fontSize: '0.88rem', fontWeight: 600, color: '#1e293b' }}>
                              Labour
                            </span>
                          </label>
                        </div>

                        {/* Oil Cleaning Checkbox */}
                        <div className="um-form-group">
                          <label className="um-form-label" style={{ marginBottom: 6 }}>Oil Cleaning</label>
                          <label style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 10,
                            minHeight: 42,
                            padding: '8px 14px',
                            background: '#f8fafc',
                            borderRadius: 8,
                            border: '1px solid #e2e8f0',
                            cursor: 'pointer',
                            userSelect: 'none',
                          }}>
                            <input
                              type="checkbox"
                              checked={Boolean(form.oil_cleaning)}
                              onChange={(e) => setForm({ ...form, oil_cleaning: e.target.checked })}
                              style={{ width: 18, height: 18, cursor: 'pointer', accentColor: '#2563eb' }}
                            />
                            <span style={{ fontSize: '0.88rem', fontWeight: 600, color: '#1e293b' }}>
                              Oil Cleaning
                            </span>
                          </label>
                        </div>

                        {/* Advance Payment (₹) - Only for Taken mode */}
                        {form.challan_type !== 'Return' && (
                          <div className="um-form-group">
                            <label className="um-form-label">
                              Advance Payment (₹)
                              <span className="optional-badge">
                                {parseFloat(form.advance_payment) > 0 ? 'Creates Payment Record' : 'Optional'}
                              </span>
                            </label>
                            <input
                              type="text"
                              inputMode="decimal"
                              className={`um-form-input no-icon ${formErrors.advance_payment ? 'has-error' : ''}`}
                              placeholder="0.00"
                              value={form.advance_payment || ''}
                              onChange={(e) => {
                                setForm({ ...form, advance_payment: sanitizeDecimal(e.target.value) });
                                if (formErrors.advance_payment) {
                                  setFormErrors((prev) => ({ ...prev, advance_payment: undefined }));
                                }
                              }}
                            />
                            {formErrors.advance_payment && (
                              <span className="um-input-error">{formErrors.advance_payment}</span>
                            )}
                            {parseFloat(form.advance_payment) > 0 && (
                              <span style={{ fontSize: '0.74rem', color: '#059669', display: 'block', marginTop: 4 }}>
                                ✓ A &apos;Received&apos; payment entry will be created/updated automatically.
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
              </div>

              {/* Modal Footer */}
              <div className="um-modal-footer">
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
                  id="save-challan-submit-btn"
                >
                  {submitting ? (
                    <>
                      <div className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} />
                      <span>Saving Challan...</span>
                    </>
                  ) : (
                    <span>{isEditOpen ? 'Update Challan' : 'Save Challan'}</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================== */}
      {/* MODAL: VIEW CHALLAN DETAILS                */}
      {/* ========================================== */}
      {isViewOpen && activeChallan && (
        <div
          className="um-modal-backdrop"
          onClick={() => setIsViewOpen(false)}
        >
          <div
            className="um-modal-dialog modal-challan"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="view-challan-modal-title"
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
                  <h3 id="view-challan-modal-title" className="um-modal-title">
                    Challan {activeChallan.id}
                  </h3>
                  <p className="um-modal-subtitle">
                    Complete delivery challan, material breakdown, and payment details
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
                  <span>Loading full challan details...</span>
                </div>
              ) : (
                <>
                  {/* Summary Grid */}
                  <div className="challan-view-grid">
                    <div className="challan-view-item">
                      <span className="challan-view-label">Challan No</span>
                      <span className="challan-view-val" style={{ color: '#0369a1' }}>
                        {activeChallan.id}
                      </span>
                    </div>

                    <div className="challan-view-item">
                      <span className="challan-view-label">Challan Type</span>
                      <span className="challan-view-val">
                        {activeChallan.challan_type === 'Return' ? (
                          <span style={{ fontSize: '0.78rem', fontWeight: 700, padding: '2px 8px', borderRadius: 4, background: '#fef3c7', color: '#b45309', border: '1px solid #fde68a' }}>
                            ↩ Return
                          </span>
                        ) : (
                          <span style={{ fontSize: '0.78rem', fontWeight: 600, padding: '2px 8px', borderRadius: 4, background: '#f0f9ff', color: '#0369a1', border: '1px solid #bae6fd' }}>
                            Taken
                          </span>
                        )}
                      </span>
                    </div>

                    <div className="challan-view-item">
                      <span className="challan-view-label">Date &amp; Time</span>
                      <span className="challan-view-val">
                        {formatDateTime(activeChallan.date_and_time)}
                      </span>
                    </div>

                    <div className="challan-view-item">
                      <span className="challan-view-label">Customer Name</span>
                      <span className="challan-view-val" style={{ fontWeight: 700 }}>
                        {activeChallan.customer_name}
                      </span>
                    </div>

                    <div className="challan-view-item">
                      <span className="challan-view-label">Mobile Number</span>
                      <span className="challan-view-val">
                        {activeChallan.mobile_number || '—'}
                      </span>
                    </div>

                    <div className="challan-view-item">
                      <span className="challan-view-label">Site Delivery Location</span>
                      <span className="challan-view-val">
                        {activeChallan.site_display || activeChallan.site_address1 || '—'}
                      </span>
                    </div>

                    <div className="challan-view-item">
                      <span className="challan-view-label">Vehicle Number</span>
                      <span className="challan-view-val">
                        {activeChallan.vehicle_no || '—'}
                      </span>
                    </div>

                    <div className="challan-view-item">
                      <span className="challan-view-label">Challan Number</span>
                      <span className="challan-view-val">
                        {activeChallan.challan_number !== null && activeChallan.challan_number !== undefined
                          ? activeChallan.challan_number
                          : '—'}
                      </span>
                    </div>

                    <div className="challan-view-item">
                      <span className="challan-view-label">Quotation Ref</span>
                      <span className="challan-view-val">
                        {activeChallan.quotation_id ? activeChallan.quotation_id : 'None'}
                      </span>
                    </div>

                    {activeChallan.challan_type === 'Return' ? (
                      <div className="challan-view-item">
                        <span className="challan-view-label">Total Returned Items</span>
                        <span className="challan-view-val" style={{ color: '#0369a1', fontWeight: 700 }}>
                          {(activeChallan.items || []).reduce((acc, it) => acc + (Number(it.qty) || 0), 0)}
                        </span>
                      </div>
                    ) : (
                      <div className="challan-view-item">
                        <span className="challan-view-label">Advance Payment Status</span>
                        <span className="challan-view-val" style={{ color: activeChallan.advance_payment > 0 ? '#059669' : '#64748b' }}>
                          {activeChallan.advance_payment > 0
                            ? `${formatCurrency(activeChallan.advance_payment)} (Payment ${activeChallan.payment_id})`
                            : '₹0.00 (No advance)'}
                        </span>
                      </div>
                    )}
                  </div>

                  {activeChallan.customer_address && (
                    <div style={{ background: '#f8fafc', padding: '10px 14px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: '0.85rem' }}>
                      <span style={{ fontWeight: 600, color: '#475569', display: 'block', marginBottom: 2 }}>Customer Address:</span>
                      <span style={{ color: '#1e293b' }}>{activeChallan.customer_address}</span>
                    </div>
                  )}

                  {/* Material Items Table */}
                  <div className="quotation-items-container" style={{ margin: '8px 0' }}>
                    <div className="quotation-items-header">
                      <div className="quotation-items-title">
                        <span>
                          {activeChallan.challan_type === 'Return' ? 'Return Material Items' : 'Challan Material Items'} ({activeChallan.items?.length || 0})
                        </span>
                      </div>
                    </div>

                    <div className="quotation-items-table-wrap">
                      {activeChallan.challan_type === 'Return' ? (
                        activeChallan.items && activeChallan.items.length > 0 ? (
                          <table className="quotation-items-table">
                            <thead>
                              <tr>
                                <th style={{ width: 40, textAlign: 'center' }}>#</th>
                                <th>Material Name</th>
                                <th style={{ width: 110, textAlign: 'center' }}>Return Qty</th>
                                <th style={{ width: 110, textAlign: 'center' }}>Scrap Qty</th>
                                <th style={{ width: 110, textAlign: 'center' }}>Excess Qty</th>
                                <th>Remarks</th>
                              </tr>
                            </thead>
                            <tbody>
                              {activeChallan.items.map((it, idx) => (
                                <tr key={it.id || idx}>
                                  <td style={{ textAlign: 'center', color: '#64748b' }}>{idx + 1}</td>
                                  <td style={{ fontWeight: 600 }}>{it.material_name || `Material #${it.material_id}`}</td>
                                  <td style={{ textAlign: 'center', fontWeight: 700, color: '#1d4ed8' }}>
                                    {it.return_qty !== undefined ? it.return_qty : it.qty}
                                  </td>
                                  <td style={{ textAlign: 'center', fontWeight: 700, color: (Number(it.scrap_qty) || 0) > 0 ? '#dc2626' : '#64748b' }}>
                                    {it.scrap_qty || 0}
                                  </td>
                                  <td style={{ textAlign: 'center', fontWeight: 700, color: (Number(it.excess_qty) || 0) > 0 ? '#d97706' : '#64748b' }}>
                                    {it.excess_qty || 0}
                                  </td>
                                  <td style={{ color: '#64748b', fontSize: '0.85rem' }}>{it.remarks || '—'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : (
                          <div style={{ padding: '24px 16px', textAlign: 'center', color: '#64748b', fontSize: '0.88rem' }}>
                            No material items recorded for this Return Challan.
                          </div>
                        )
                      ) : (
                        <table className="quotation-items-table">
                          <thead>
                            <tr>
                              <th style={{ width: 40, textAlign: 'center' }}>#</th>
                              <th>Material Name</th>
                              <th style={{ width: 90, textAlign: 'center' }}>Qty</th>
                              <th>Remarks</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(activeChallan.items || []).map((it, idx) => (
                              <tr key={it.id || idx}>
                                <td style={{ textAlign: 'center', color: '#64748b' }}>{idx + 1}</td>
                                <td style={{ fontWeight: 600 }}>{it.material_name || `Material #${it.material_id}`}</td>
                                <td style={{ textAlign: 'center', fontWeight: 700 }}>{it.qty}</td>
                                <td style={{ color: '#64748b', fontSize: '0.85rem' }}>{it.remarks || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </div>

                  {/* Summary Footer */}
                  {activeChallan.challan_type === 'Return' ? (
                    <div style={{ background: '#f8fafc', padding: '16px', borderRadius: 10, border: '1px solid #e2e8f0', marginTop: 6 }}>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 14 }}>
                        <div>
                          <div style={{ fontSize: '0.78rem', color: '#64748b' }}>Returned Items</div>
                          <div style={{ fontSize: '1.05rem', fontWeight: 700, color: '#1e293b', fontFamily: 'monospace' }}>
                            {(activeChallan.items || []).length} items
                          </div>
                        </div>

                        <div>
                          <div style={{ fontSize: '0.78rem', color: '#0369a1', fontWeight: 600 }}>Total Return Qty</div>
                          <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#0369a1', fontFamily: 'monospace' }}>
                            {(activeChallan.items || []).reduce((acc, it) => acc + (Number(it.return_qty !== undefined ? it.return_qty : it.qty) || 0), 0)}
                          </div>
                        </div>

                        <div>
                          <div style={{ fontSize: '0.78rem', color: '#dc2626', fontWeight: 600 }}>Total Scrap Qty</div>
                          <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#dc2626', fontFamily: 'monospace' }}>
                            {(activeChallan.items || []).reduce((acc, it) => acc + (Number(it.scrap_qty) || 0), 0)}
                          </div>
                        </div>

                        <div>
                          <div style={{ fontSize: '0.78rem', color: '#d97706', fontWeight: 600 }}>Total Excess Qty</div>
                          <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#d97706', fontFamily: 'monospace' }}>
                            {(activeChallan.items || []).reduce((acc, it) => acc + (Number(it.excess_qty) || 0), 0)}
                          </div>
                        </div>

                        <div>
                          <div style={{ fontSize: '0.78rem', color: '#64748b' }}>Labour</div>
                          <div style={{ fontSize: '1rem', fontWeight: 700, color: activeChallan.labour ? '#1e293b' : '#64748b' }}>
                            {activeChallan.labour ? 'Yes' : 'No'}
                          </div>
                        </div>

                        <div>
                          <div style={{ fontSize: '0.78rem', color: '#64748b' }}>Oil Cleaning</div>
                          <div style={{ fontSize: '1rem', fontWeight: 700, color: activeChallan.oil_cleaning ? '#1e293b' : '#64748b' }}>
                            {activeChallan.oil_cleaning ? 'Yes' : 'No'}
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div style={{ background: '#f8fafc', padding: '16px', borderRadius: 10, border: '1px solid #e2e8f0', marginTop: 6 }}>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 14 }}>
                        <div>
                          <div style={{ fontSize: '0.78rem', color: '#64748b' }}>Items Count</div>
                          <div style={{ fontSize: '1.05rem', fontWeight: 700, color: '#1e293b', fontFamily: 'monospace' }}>
                            {(activeChallan.items || []).length} items
                          </div>
                        </div>

                        <div>
                          <div style={{ fontSize: '0.78rem', color: '#64748b' }}>Total Quantity</div>
                          <div style={{ fontSize: '1.05rem', fontWeight: 700, color: '#1e293b', fontFamily: 'monospace' }}>
                            {(activeChallan.items || []).reduce((acc, it) => acc + (Number(it.qty) || 0), 0)}
                          </div>
                        </div>

                        <div>
                          <div style={{ fontSize: '0.78rem', color: '#64748b' }}>Labour</div>
                          <div style={{ fontSize: '1rem', fontWeight: 700, color: activeChallan.labour ? '#1e293b' : '#64748b' }}>
                            {activeChallan.labour ? 'Yes' : 'No'}
                          </div>
                        </div>

                        <div>
                          <div style={{ fontSize: '0.78rem', color: '#64748b' }}>Oil Cleaning</div>
                          <div style={{ fontSize: '1rem', fontWeight: 700, color: activeChallan.oil_cleaning ? '#1e293b' : '#64748b' }}>
                            {activeChallan.oil_cleaning ? 'Yes' : 'No'}
                          </div>
                        </div>

                        <div>
                          <div style={{ fontSize: '0.78rem', color: '#059669', fontWeight: 600 }}>Advance Paid (Received)</div>
                          <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#059669', fontFamily: 'monospace' }}>
                            {formatCurrency(activeChallan.advance_payment || 0)}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="um-modal-footer">
              {canEdit && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    setIsViewOpen(false);
                    handleOpenEdit(activeChallan);
                  }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: 6 }}>
                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                  </svg>
                  <span>Edit Challan</span>
                </button>
              )}

              <button
                type="button"
                className="btn-primary"
                onClick={() => setIsViewOpen(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================== */}
      {/* MODAL: DELETE CHALLAN CONFIRMATION         */}
      {/* ========================================== */}
      {isDeleteOpen && activeChallan && (
        <div
          className="um-modal-backdrop"
          onClick={() => !submitting && setIsDeleteOpen(false)}
        >
          <div
            className="um-modal-dialog modal-danger"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-challan-modal-title"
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
                  <h3 id="delete-challan-modal-title" className="um-modal-title">Delete Challan</h3>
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
                Are you sure you want to delete <strong>Challan {activeChallan.id}</strong> for customer <strong>&quot;{activeChallan.customer_name}&quot;</strong>?
              </p>
              <p style={{ fontSize: '0.84rem', color: 'var(--rose-600)', background: 'var(--rose-50)', padding: '10px 14px', borderRadius: 8, border: '1px solid var(--rose-200)' }}>
                <strong>Warning:</strong> All associated material items and the linked advance payment record
                {activeChallan.payment_id ? ` (Payment ${activeChallan.payment_id})` : ''} will be permanently deleted. This action cannot be reversed.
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
                id="confirm-delete-challan-btn"
              >
                {submitting ? (
                  <>
                    <div className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <span>Delete Challan</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

