'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import ToastNotification from '@/components/ToastNotification';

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
  // ==========================================
  // STATE: CHALLANS LIST
  // ==========================================
  const [challans, setChallans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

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
  const [partiesMap, setPartiesMap] = useState({});
  const [partiesLoading, setPartiesLoading] = useState(false);
  const [comboboxOpen, setComboboxOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const comboboxRef = useRef(null);

  // ==========================================
  // STATE: SITES (FOR SITE ADDRESS COMBOBOX)
  // ==========================================
  const [sitesList, setSitesList] = useState([]);
  const [siteComboboxOpen, setSiteComboboxOpen] = useState(false);
  const [siteHighlightedIndex, setSiteHighlightedIndex] = useState(-1);
  const siteComboboxRef = useRef(null);

  // ==========================================
  // STATE: RETURN SELECT SITE COMBOBOX (FOR RETURN MODE)
  // ==========================================
  const [returnSiteComboboxOpen, setReturnSiteComboboxOpen] = useState(false);
  const [returnSiteHighlightedIndex, setReturnSiteHighlightedIndex] = useState(-1);
  const returnSiteComboboxRef = useRef(null);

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
    challan_no: '',
    challan_type: 'Taken',
    date_and_time: '',
    site_id: '',
    site_address: '',
    quotation_number: '',
    customer_name: '',
    customer_address: '',
    mobile_number: '',
    vehicle_no: '',
    labour: false,
    oil_cleaning: false,
    advance_payment: '',
  };

  const createEmptyItem = (issueDate = '') => ({
    id: Date.now() + Math.random(),
    material_id: '',
    material_name: '',
    qty: '1',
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

  // Format Date & Time for display
  const formatDateTime = (isoString) => {
    if (!isoString) return '—';
    try {
      const d = new Date(isoString);
      if (isNaN(d.getTime())) return isoString;
      return d.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    } catch {
      return isoString;
    }
  };

  // Get current local datetime formatted for <input type="datetime-local" />
  const getCurrentLocalDateTime = () => {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const y = now.getFullYear();
    const m = pad(now.getMonth() + 1);
    const d = pad(now.getDate());
    const h = pad(now.getHours());
    const min = pad(now.getMinutes());
    return `${y}-${m}-${d}T${h}:${min}`;
  };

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
        const names = [];
        const map = {};

        data.parties.forEach((p) => {
          if (p && p.party_name && p.party_name.trim()) {
            const cleanName = p.party_name.trim();
            names.push(cleanName);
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
            map[cleanName.toLowerCase()] = partyObj;
            map[String(p.id)] = partyObj;
          }
        });

        const uniqueSorted = Array.from(new Set(names)).sort((a, b) =>
          a.localeCompare(b, undefined, { sensitivity: 'base' })
        );
        setPartyNames(uniqueSorted);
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
  // DATA FETCHING: RETURNABLE MATERIALS FOR SELECTED SITE (RETURN MODE)
  // Calls /api/challans/returnable-materials?site_id={siteId}
  // Calculates material balance (Total Taken - Total Returned)
  // Only materials with balance_qty > 0 are returned by the API
  // ==========================================
  const fetchReturnableMaterials = useCallback(async (siteId, excludeChallanNo = null, existingItems = null) => {
    if (!siteId) {
      setItems([]);
      return;
    }
    try {
      setReturnableMaterialsLoading(true);
      setReturnableMaterialsError(null);
      let url = `/api/challans/returnable-materials?site_id=${encodeURIComponent(siteId)}`;
      if (excludeChallanNo) {
        url += `&exclude_challan_no=${encodeURIComponent(excludeChallanNo)}`;
      }
      const res = await fetch(url);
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
          return {
            id: m.material_id,
            material_id: matIdStr,
            material_name: m.material_name,
            taken_qty: m.balance_qty, // Outstanding balance eligible for return
            return_qty: existing ? String(existing.return_qty !== undefined ? existing.return_qty : existing.qty || 0) : '0',
            scrap_qty: existing ? String(existing.scrap_qty || 0) : '0',
            remarks: existing?.remarks || '',
          };
        });

        // In edit mode, if an existing returned item is not in the list (e.g. balance is 0 without this challan)
        if (Array.isArray(existingItems)) {
          existingItems.forEach((it) => {
            const matIdStr = String(it.material_id);
            if (!mapped.some((m) => m.material_id === matIdStr)) {
              mapped.push({
                id: it.material_id,
                material_id: matIdStr,
                material_name: it.material_name || `Material #${it.material_id}`,
                taken_qty: Number(it.return_qty !== undefined ? it.return_qty : it.qty || 0),
                return_qty: String(it.return_qty !== undefined ? it.return_qty : it.qty || 0),
                scrap_qty: String(it.scrap_qty || 0),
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
      if (returnSiteComboboxRef.current && !returnSiteComboboxRef.current.contains(event.target)) {
        setReturnSiteComboboxOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // Filtered party names for combobox search
  const filteredPartyNames = useMemo(() => {
    if (!form.customer_name?.trim()) {
      return partyNames;
    }
    const q = form.customer_name.trim().toLowerCase();
    return partyNames.filter((name) => name.toLowerCase().includes(q));
  }, [partyNames, form.customer_name]);

  // Combobox: user selects a party from dropdown
  // Automatically fetches and populates customer details & fetches customer sites
  const handleSelectParty = async (selectedPartyName) => {
    let partyDetails = partiesMap[selectedPartyName.toLowerCase()] || partiesMap[selectedPartyName.trim().toLowerCase()];

    // If not found in map or missing mobile number, fetch directly from Parties API
    if (!partyDetails || !partyDetails.id || !partyDetails.mobile) {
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

    setForm((prev) => ({
      ...prev,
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

    // Fetch site addresses using the newly selected party_id
    if (partyId) {
      fetchSitesForParty(partyId);
    } else {
      setSitesList([]);
    }
  };

  // Combobox: user types into input to filter
  const handleCustomerNameChange = (e) => {
    const value = e.target.value;
    if (!value || !value.trim()) {
      setForm((prev) => ({
        ...prev,
        customer_name: value,
        customer_address: '',
        mobile_number: '',
        site_address: '',
        site_id: null,
      }));
      setSitesList([]);
    } else {
      setForm((prev) => ({ ...prev, customer_name: value }));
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
      const val = form.customer_name?.trim() || '';
      if (!val) {
        setForm((prev) => ({
          ...prev,
          customer_name: '',
          customer_address: '',
          mobile_number: '',
          site_address: '',
          site_id: null,
        }));
        setSitesList([]);
        return;
      }

      const matched = partyNames.find(
        (p) => p.toLowerCase() === val.toLowerCase()
      );

      if (matched) {
        handleSelectParty(matched);
      } else {
        // Disallow custom manual entries not present in API response
        setForm((prev) => ({
          ...prev,
          customer_name: '',
          customer_address: '',
          mobile_number: '',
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
        prev < filteredPartyNames.length - 1 ? prev + 1 : 0
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        prev > 0 ? prev - 1 : filteredPartyNames.length - 1
      );
    } else if (e.key === 'Enter') {
      if (comboboxOpen && highlightedIndex >= 0 && highlightedIndex < filteredPartyNames.length) {
        e.preventDefault();
        handleSelectParty(filteredPartyNames[highlightedIndex]);
      }
    } else if (e.key === 'Escape') {
      setComboboxOpen(false);
    }
  };

  // ==========================================
  // RETURN SELECT SITE COMBOBOX LOGIC (FOR RETURN MODE)
  // All available sites independently of customer selection
  // ==========================================
  const allSitesList = useMemo(() => {
    return (sites || [])
      .map((s) => ({
        id: s.id,
        formattedAddress: formatSiteAddress(s),
        raw: s,
      }))
      .filter((s) => Boolean(s.formattedAddress && s.formattedAddress.trim()));
  }, [sites]);

  const filteredReturnSites = useMemo(() => {
    if (!form.site_address?.trim()) {
      return allSitesList;
    }
    const q = form.site_address.trim().toLowerCase();
    return allSitesList.filter((item) =>
      item.formattedAddress.toLowerCase().includes(q) ||
      (item.raw?.party_name && item.raw.party_name.toLowerCase().includes(q))
    );
  }, [allSitesList, form.site_address]);

  // Clear handler for Return Select Site (Create Challan form)
  // Clears site, auto-populated customer name, address, mobile, and return material items
  const handleClearReturnSite = (keepOpen = false) => {
    if (!isCreateOpen) {
      setForm((prev) => ({
        ...prev,
        site_address: '',
        site_id: null,
      }));
      setItems([]);
      setReturnableMaterialsError(null);
      setReturnSiteComboboxOpen(keepOpen);
      setReturnSiteHighlightedIndex(-1);
      return;
    }

    setForm((prev) => ({
      ...prev,
      site_address: '',
      site_id: null,
      customer_name: '',
      customer_address: '',
      mobile_number: '',
      quotation_number: '',
    }));
    setQuotationSearch('');
    setSitesList([]);
    setItems([]);
    setReturnableMaterialsError(null);
    setReturnSiteComboboxOpen(keepOpen);
    setReturnSiteHighlightedIndex(-1);
    setFormErrors((prev) => {
      const next = { ...prev };
      delete next.site_address;
      delete next.site_id;
      delete next.customer_name;
      delete next.mobile_number;
      delete next.items;
      return next;
    });
  };

  const handleSelectReturnSite = (siteItem) => {
    const raw = siteItem.raw;
    const autoPartyName = raw?.party_name || '';
    const autoMobile = raw?.party_mobile || '';
    let partyDetails = autoPartyName
      ? (partiesMap[autoPartyName.toLowerCase()] || partiesMap[autoPartyName.trim().toLowerCase()])
      : null;
    if (!partyDetails && raw?.party_id) {
      partyDetails = Object.values(partiesMap).find(
        (p) => String(p.id) === String(raw.party_id) || String(p.party_id) === String(raw.party_id)
      ) || null;
    }
    const autoCustomerAddress = partyDetails ? formatCustomerAddress(partyDetails) : '';
    const autoMobileNumber = autoMobile || partyDetails?.mobile || '';

    setForm((prev) => ({
      ...prev,
      site_address: siteItem.formattedAddress,
      site_id: siteItem.id,
      customer_name: autoPartyName,
      customer_address: autoCustomerAddress,
      mobile_number: autoMobileNumber,
    }));

    setReturnSiteComboboxOpen(false);
    setReturnSiteHighlightedIndex(-1);

    if (formErrors.site_address || formErrors.site_id || formErrors.customer_name || formErrors.mobile_number || formErrors.items) {
      setFormErrors((prev) => ({
        ...prev,
        site_address: null,
        site_id: null,
        customer_name: null,
        mobile_number: null,
        items: null,
      }));
    }

    if (raw?.party_id) {
      fetchSitesForParty(raw.party_id);
    } else {
      setSitesList([]);
    }

    // Automatically retrieve previous Taken & Return challans for site and calculate returnable materials
    if (siteItem?.id) {
      fetchReturnableMaterials(
        siteItem.id,
        isEditOpen && activeChallan?.challan_type === 'Return' ? activeChallan.challan_no : null,
        isEditOpen && activeChallan?.challan_type === 'Return' ? activeChallan.items : null
      );
    }
  };

  const handleReturnSiteChange = (e) => {
    const value = e.target.value;
    if (!value || !value.trim()) {
      handleClearReturnSite(true);
      return;
    }
    const matched = allSitesList.find(
      (s) => s.formattedAddress.toLowerCase() === value.trim().toLowerCase()
    );
    if (matched) {
      handleSelectReturnSite(matched);
      setReturnSiteComboboxOpen(true);
      return;
    }
    if (isCreateOpen) {
      setForm((prev) => ({
        ...prev,
        site_address: value,
        site_id: null,
        customer_name: '',
        customer_address: '',
        mobile_number: '',
      }));
      setSitesList([]);
      setItems([]);
    } else {
      setForm((prev) => ({
        ...prev,
        site_address: value,
        site_id: null,
      }));
    }
    setReturnSiteComboboxOpen(true);
    setReturnSiteHighlightedIndex(0);
    if (formErrors.site_address || formErrors.site_id) {
      setFormErrors((prev) => ({ ...prev, site_address: null, site_id: null }));
    }
  };

  const handleReturnSiteBlur = () => {
    setTimeout(() => {
      setReturnSiteComboboxOpen(false);
      const val = form.site_address?.trim() || '';
      if (!val) {
        handleClearReturnSite(false);
        return;
      }
      const matched = allSitesList.find(
        (s) => s.formattedAddress.toLowerCase() === val.toLowerCase()
      );
      if (matched) {
        handleSelectReturnSite(matched);
      } else {
        if (isCreateOpen) {
          handleClearReturnSite(false);
          showToast('Please select a valid site from the dropdown list.', 'error');
        } else {
          setForm((prev) => ({ ...prev, site_id: null }));
        }
      }
    }, 180);
  };

  const handleReturnSiteKeyDown = (e) => {
    if (!returnSiteComboboxOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setReturnSiteComboboxOpen(true);
        setReturnSiteHighlightedIndex(0);
        return;
      }
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setReturnSiteHighlightedIndex((prev) =>
        prev < filteredReturnSites.length - 1 ? prev + 1 : 0
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setReturnSiteHighlightedIndex((prev) =>
        prev > 0 ? prev - 1 : filteredReturnSites.length - 1
      );
    } else if (e.key === 'Enter') {
      if (returnSiteComboboxOpen && returnSiteHighlightedIndex >= 0 && returnSiteHighlightedIndex < filteredReturnSites.length) {
        e.preventDefault();
        handleSelectReturnSite(filteredReturnSites[returnSiteHighlightedIndex]);
      }
    } else if (e.key === 'Escape') {
      setReturnSiteComboboxOpen(false);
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
    if (isCreateOpen && form.challan_type === 'Return') {
      const fullSite = allSitesList.find((s) => s.id === siteItem.id) || siteItem;
      handleSelectReturnSite(fullSite);
      setSiteComboboxOpen(false);
      setSiteHighlightedIndex(-1);
      return;
    }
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
  };

  // Combobox: user types into site address input to filter
  const handleSiteAddressChange = (e) => {
    const value = e.target.value;
    if (isCreateOpen && form.challan_type === 'Return') {
      if (!value || !value.trim()) {
        handleClearReturnSite(false);
        return;
      }
      const matched = allSitesList.find(
        (s) => s.formattedAddress.toLowerCase() === value.trim().toLowerCase()
      );
      if (matched) {
        handleSelectReturnSite(matched);
        return;
      }
      setForm((prev) => ({
        ...prev,
        site_address: value,
        site_id: null,
        customer_name: '',
        customer_address: '',
        mobile_number: '',
      }));
      setSitesList([]);
      setItems([]);
      setSiteComboboxOpen(true);
      setSiteHighlightedIndex(0);
      return;
    }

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
    if (formErrors.site_address || formErrors.site_id) {
      setFormErrors((prev) => ({ ...prev, site_address: null, site_id: null }));
    }
  };

  // Combobox: close site dropdown on blur
  const handleSiteAddressBlur = () => {
    setTimeout(() => {
      setSiteComboboxOpen(false);
      const val = form.site_address?.trim() || '';
      if (!val) {
        if (isCreateOpen && form.challan_type === 'Return') {
          handleClearReturnSite(false);
        } else {
          setForm((prev) => ({ ...prev, site_id: null }));
        }
        return;
      }
      if (isCreateOpen && form.challan_type === 'Return') {
        const matched = allSitesList.find(
          (s) => s.formattedAddress.toLowerCase() === val.toLowerCase()
        );
        if (matched) {
          handleSelectReturnSite(matched);
        } else {
          handleClearReturnSite(false);
        }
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
      const cNum = String(item.challan_no || '').toLowerCase();
      const cName = (item.customer_name || '').toLowerCase();
      const vNum = (item.vehicle_no || '').toLowerCase();
      const sAddr = (item.site_address1 || '').toLowerCase();
      const sPlace = (item.place || '').toLowerCase();
      const pName = (item.party_name || '').toLowerCase();
      const sDisplay = (item.site_display || '').toLowerCase();
      const cType = (item.challan_type || '').toLowerCase();
      return (
        cNum.includes(q) ||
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
          if (!item.qty || parseInt(item.qty, 10) <= 0) {
            item.qty = '1';
          }
          if (!item.issue_date) {
            item.issue_date = form.date_and_time || '';
          }
        } else {
          item.material_name = '';
        }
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
      const hadQuotation = Boolean(form.quotation_number);
      const updatedCustomerName = hadQuotation ? '' : form.customer_name;
      const updatedSiteAddress = hadQuotation ? '' : form.site_address;
      const updatedSiteId = hadQuotation ? null : form.site_id;

      setForm((prev) => ({
        ...prev,
        challan_type: 'Return',
        quotation_number: '',
        labour: false,
        oil_cleaning: false,
        advance_payment: '',
        customer_name: updatedCustomerName,
        customer_address: hadQuotation ? '' : prev.customer_address,
        mobile_number: hadQuotation ? '' : prev.mobile_number,
        site_address: updatedSiteAddress,
        site_id: updatedSiteId,
      }));
      setQuotationSearch('');
      setQuotationComboboxOpen(false);
      setQuotationHighlightedIndex(-1);
      setReturnSiteComboboxOpen(false);
      setReturnSiteHighlightedIndex(-1);
      if (sites.length === 0) fetchSites();
      if (updatedSiteId) {
        fetchReturnableMaterials(updatedSiteId);
      } else {
        setItems([]);
      }
      setFormErrors({});
    } else {
      setReturnSiteComboboxOpen(false);
      setReturnSiteHighlightedIndex(-1);
      setForm((prev) => ({
        ...prev,
        challan_type: 'Taken',
        labour: false,
        oil_cleaning: false,
        advance_payment: '',
      }));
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
        quotation_number: '',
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

    setForm((prev) => ({ ...prev, quotation_number: qNum }));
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
        setForm((prev) => ({
          ...prev,
          quotation_number: qNum,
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
            const qtyStr = it.qty !== undefined && it.qty !== null ? String(parseInt(it.qty, 10) || 1) : '1';

            return {
              id: Date.now() + Math.random(),
              material_id: String(it.material_id),
              material_name: it.material_name || '',
              qty: qtyStr,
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
    return `${q.quotation_number} — ${q.customer_name}${q.project_name ? ` (${q.project_name})` : ''}`;
  }, []);

  // Sync quotationSearch text when form.quotation_number or quotations list changes
  useEffect(() => {
    if (!quotationComboboxOpen) {
      if (!form.quotation_number) {
        setQuotationSearch('');
      } else {
        const matched = quotations.find((q) => String(q.quotation_number) === String(form.quotation_number));
        if (matched) {
          setQuotationSearch(formatQuotationLabel(matched));
        } else {
          setQuotationSearch(String(form.quotation_number));
        }
      }
    }
  }, [form.quotation_number, quotations, quotationComboboxOpen, formatQuotationLabel]);

  // Filtered quotations for combobox search
  const filteredQuotations = useMemo(() => {
    const q = (quotationSearch || '').trim().toLowerCase();
    if (!q) return quotations;
    return quotations.filter((item) => {
      const num = String(item.quotation_number || '').toLowerCase();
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
      const q = quotations.find((item) => String(item.quotation_number) === String(qNum));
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
        if (form.quotation_number) {
          handleQuotationSelect('');
        }
        setQuotationSearch('');
        return;
      }
      const matched = quotations.find(
        (q) =>
          String(q.quotation_number) === val ||
          formatQuotationLabel(q).toLowerCase() === val.toLowerCase()
      );
      if (matched) {
        if (String(form.quotation_number) !== String(matched.quotation_number)) {
          handleQuotationSelect(String(matched.quotation_number));
        }
        setQuotationSearch(formatQuotationLabel(matched));
      } else {
        const current = quotations.find((q) => String(q.quotation_number) === String(form.quotation_number));
        setQuotationSearch(current ? formatQuotationLabel(current) : (form.quotation_number ? String(form.quotation_number) : ''));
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
            handleSelectQuotationOption(String(filteredQuotations[qIndex].quotation_number));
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

    let finalSiteId = form.site_id ? Number(form.site_id) : null;
    if (!finalSiteId && form.site_address && sitesList.length > 0) {
      const found = sitesList.find(
        (s) => s.formattedAddress && s.formattedAddress.toLowerCase() === form.site_address.trim().toLowerCase()
      );
      if (found) finalSiteId = found.id;
    }
    if (!finalSiteId && form.site_address && allSitesList.length > 0) {
      const found = allSitesList.find(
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

    if (form.challan_type === 'Return') {
      if (!items || items.length === 0) {
        errors.items = 'No returnable materials available for this site.';
      } else {
        const positiveItems = items.filter(
          (it) => (parseInt(it.return_qty !== undefined ? it.return_qty : it.qty, 10) || 0) > 0
        );
        if (positiveItems.length === 0) {
          errors.items = 'Please enter a Return Qty greater than 0 for at least one material.';
        } else {
          for (let i = 0; i < items.length; i++) {
            const it = items[i];
            const retQty = parseInt(it.return_qty !== undefined ? it.return_qty : it.qty, 10);
            const scrQty = parseInt(it.scrap_qty || 0, 10);
            const takenQty = Number(it.taken_qty) || 0;

            if (isNaN(retQty) || retQty < 0) {
              errors.items = `Return Qty for "${it.material_name}" cannot be negative.`;
              break;
            }
            if (retQty > takenQty) {
              errors.items = `Return Qty for "${it.material_name}" (${retQty}) cannot exceed available Taken Qty (${takenQty}).`;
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
    fetchChallans(); // Refresh list of challans
    fetchQuotations(); // Refresh list of quotations
    fetchMaterials();
    fetchSites();
    fetchPartyNames();

    setSitesList([]);
    setSiteComboboxOpen(false);
    setReturnSiteComboboxOpen(false);
    setReturnSiteHighlightedIndex(-1);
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
      if (!finalSiteId && form.site_address && allSitesList.length > 0) {
        const found = allSitesList.find(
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

      const payload = {
        challan_type: form.challan_type === 'Return' ? 'Return' : 'Taken',
        customer_name: form.customer_name.trim(),
        site_id: finalSiteId,
        quotation_number: form.quotation_number ? Number(form.quotation_number) : null,
        customer_address: form.customer_address ? form.customer_address.trim() : null,
        mobile_number: form.mobile_number ? form.mobile_number.trim() : null,
        vehicle_no: form.vehicle_no ? form.vehicle_no.trim() : null,
        labour: Boolean(form.labour),
        oil_cleaning: Boolean(form.oil_cleaning),
        advance_payment: isReturn ? 0 : (parseFloat(form.advance_payment) || 0),
        date_and_time: form.date_and_time ? new Date(form.date_and_time).toISOString() : null,
        items: isReturn
          ? items
              .filter((it) => (parseInt(it.return_qty !== undefined ? it.return_qty : it.qty, 10) || 0) > 0)
              .map((it) => ({
                material_id: Number(it.material_id),
                qty: parseInt(it.return_qty !== undefined ? it.return_qty : it.qty, 10) || 0,
                return_qty: parseInt(it.return_qty !== undefined ? it.return_qty : it.qty, 10) || 0,
                scrap_qty: parseInt(it.scrap_qty || 0, 10) || 0,
                remarks: it.remarks ? it.remarks.trim() : null,
              }))
          : items.map((it) => ({
              material_id: Number(it.material_id),
              qty: parseInt(it.qty, 10) || 0,
              remarks: it.remarks ? it.remarks.trim() : null,
              issue_date: form.date_and_time
                ? (it.issue_date ? new Date(it.issue_date).toISOString() : new Date(form.date_and_time).toISOString())
                : null,
            })),
      };

      const res = await fetch('/api/challans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast(data.message || 'Failed to create challan.', 'error');
        return;
      }

      setIsCreateOpen(false);
      showToast(
        `${form.challan_type} Challan ${data.challan?.challan_no} created successfully!${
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
    setActiveChallan(challan);
    setFormErrors({});
    fetchQuotations();
    fetchPartyNames();
    if (materials.length === 0) fetchMaterials();
    if (sites.length === 0) fetchSites();

    setSitesList([]);
    setSiteComboboxOpen(false);
    setSiteHighlightedIndex(-1);
    setReturnSiteComboboxOpen(false);
    setReturnSiteHighlightedIndex(-1);
    setQuotationComboboxOpen(false);
    setItems([createEmptyItem()]);
    setIsEditOpen(true);
    setSubmitting(true);

    try {
      const res = await fetch(`/api/challans/${challan.challan_no}`);
      const data = await res.json();

      if (data.success && data.challan) {
        const c = data.challan;
        let dateVal = '';
        if (c.date_and_time) {
          try {
            const d = new Date(c.date_and_time);
            if (!isNaN(d.getTime())) {
              const pad = (n) => String(n).padStart(2, '0');
              dateVal = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
            }
          } catch {
            dateVal = '';
          }
        }

        const isReturn = c.challan_type === 'Return';

        setForm({
          challan_no: c.challan_no,
          challan_type: isReturn ? 'Return' : 'Taken',
          date_and_time: dateVal,
          site_id: c.site_id ? String(c.site_id) : '',
          site_address: formatSiteAddress(c),
          quotation_number: isReturn ? '' : (c.quotation_number ? String(c.quotation_number) : ''),
          customer_name: c.customer_name || '',
          customer_address: c.customer_address || '',
          mobile_number: c.mobile_number || '',
          vehicle_no: c.vehicle_no || '',
          labour: Boolean(c.labour),
          oil_cleaning: Boolean(c.oil_cleaning),
          advance_payment: c.advance_payment && parseFloat(c.advance_payment) > 0 ? String(c.advance_payment) : '',
        });
        if (isReturn) {
          setQuotationSearch('');
        } else if (c.quotation_number) {
          const matched = quotations.find((q) => String(q.quotation_number) === String(c.quotation_number));
          setQuotationSearch(matched ? formatQuotationLabel(matched) : String(c.quotation_number));
        } else {
          setQuotationSearch('');
        }

        // Fetch sites for this customer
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
          if (c.site_id) {
            fetchReturnableMaterials(c.site_id, c.challan_no, c.items);
          } else {
            setItems([]);
          }
        } else if (Array.isArray(c.items) && c.items.length > 0) {
          setItems(
            c.items.map((it) => {
              let itemIssueDate = '';
              if (it.issue_date) {
                try {
                  const d = new Date(it.issue_date);
                  if (!isNaN(d.getTime())) {
                    const pad = (n) => String(n).padStart(2, '0');
                    itemIssueDate = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
                  }
                } catch {
                  itemIssueDate = '';
                }
              }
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
      if (!finalSiteId && form.site_address && allSitesList.length > 0) {
        const found = allSitesList.find(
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

      const payload = {
        challan_type: form.challan_type === 'Return' ? 'Return' : 'Taken',
        customer_name: form.customer_name.trim(),
        site_id: finalSiteId,
        quotation_number: form.quotation_number ? Number(form.quotation_number) : null,
        customer_address: form.customer_address ? form.customer_address.trim() : null,
        mobile_number: form.mobile_number ? form.mobile_number.trim() : null,
        vehicle_no: form.vehicle_no ? form.vehicle_no.trim() : null,
        labour: Boolean(form.labour),
        oil_cleaning: Boolean(form.oil_cleaning),
        advance_payment: isReturn ? 0 : (parseFloat(form.advance_payment) || 0),
        date_and_time: form.date_and_time ? new Date(form.date_and_time).toISOString() : null,
        items: isReturn
          ? items
              .filter((it) => (parseInt(it.return_qty !== undefined ? it.return_qty : it.qty, 10) || 0) > 0)
              .map((it) => ({
                material_id: Number(it.material_id),
                qty: parseInt(it.return_qty !== undefined ? it.return_qty : it.qty, 10) || 0,
                return_qty: parseInt(it.return_qty !== undefined ? it.return_qty : it.qty, 10) || 0,
                scrap_qty: parseInt(it.scrap_qty || 0, 10) || 0,
                remarks: it.remarks ? it.remarks.trim() : null,
              }))
          : items.map((it) => ({
              material_id: Number(it.material_id),
              qty: parseInt(it.qty, 10) || 0,
              remarks: it.remarks ? it.remarks.trim() : null,
              issue_date: form.date_and_time
                ? (it.issue_date ? new Date(it.issue_date).toISOString() : new Date(form.date_and_time).toISOString())
                : null,
            })),
      };

      const res = await fetch(`/api/challans/${activeChallan.challan_no}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast(data.message || 'Failed to update challan.', 'error');
        return;
      }

      setIsEditOpen(false);
      showToast(`Challan ${activeChallan.challan_no} updated successfully!`, 'success');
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
      const res = await fetch(`/api/challans/${challan.challan_no}`);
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
    setActiveChallan(challan);
    setIsDeleteOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!activeChallan) return;

    setSubmitting(true);
    try {
      const res = await fetch(`/api/challans/${activeChallan.challan_no}`, {
        method: 'DELETE',
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast(data.message || 'Failed to delete challan.', 'error');
        return;
      }

      setIsDeleteOpen(false);
      showToast(`Challan ${activeChallan.challan_no} deleted successfully.`, 'success');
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
        <div className="ps-section-top-block">
          <div className="ps-title-row">
            <div className="ps-icon-badge">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
                <rect x="8" y="2" width="8" height="4" rx="1" ry="1" />
                <path d="M9 14l2 2 4-4" />
              </svg>
            </div>
            <h2 id="challans-heading" className="ps-section-title">
              Challan Management ({challans.length})
            </h2>
          </div>

          <p className="ps-instruction-text">
            Manage delivery challans, track site materials, vehicle numbers, and automatic advance payments.
          </p>

          {/* Search Bar + Create Challan Button */}
          <div className="ps-toolbar-row">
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
          </div>
        </div>

        {/* Challans Table Card */}
        <div className="ps-fixed-table-card" style={{ height: 'auto', minHeight: '400px' }}>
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
              {!search && (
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
            <div className="ps-table-scroll-container">
              <table className="um-table" id="challans-data-table">
                <thead>
                  <tr>
                    <th style={{ width: 110 }}>Challan Number</th>
                    <th style={{ width: 160 }}>Date &amp; Time</th>
                    <th>Customer Name</th>
                    <th>Site</th>
                    <th style={{ width: 130 }}>Vehicle Number</th>
                    <th style={{ textAlign: 'right', width: 150 }}>Advance Payment</th>
                    <th style={{ textAlign: 'right', width: 130 }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredChallans.map((c) => (
                    <tr key={c.challan_no} className="ps-table-row" id={`challan-row-${c.challan_no}`}>
                      {/* Challan Number */}
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                          <span className="challan-number-badge">
                            {c.challan_no}
                          </span>
                          {c.challan_type === 'Return' ? (
                            <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '2px 6px', borderRadius: 4, background: '#fef3c7', color: '#b45309', border: '1px solid #fde68a' }}>
                              ↩ Return
                            </span>
                          ) : (
                            <span style={{ fontSize: '0.68rem', fontWeight: 600, padding: '2px 6px', borderRadius: 4, background: '#f0f9ff', color: '#0369a1', border: '1px solid #bae6fd' }}>
                              Taken
                            </span>
                          )}
                        </div>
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
                          {c.site_display || c.site_address1 || <span className="text-muted">—</span>}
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
                          {/* View Action */}
                          <button
                            type="button"
                            className="um-action-btn view-btn"
                            title={`View Challan ${c.challan_no}`}
                            onClick={() => handleOpenView(c)}
                            id={`view-challan-${c.challan_no}`}
                            aria-label={`View Challan ${c.challan_no}`}
                          >
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                              <circle cx="12" cy="12" r="3" />
                            </svg>
                          </button>

                          {/* Edit Action */}
                          <button
                            type="button"
                            className="um-action-btn edit-btn"
                            title={`Edit Challan ${c.challan_no}`}
                            onClick={() => handleOpenEdit(c)}
                            id={`edit-challan-${c.challan_no}`}
                            aria-label={`Edit Challan ${c.challan_no}`}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                              <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                            </svg>
                          </button>

                          {/* Delete Action */}
                          <button
                            type="button"
                            className="um-action-btn delete-btn"
                            title={`Delete Challan ${c.challan_no}`}
                            onClick={() => handleOpenDelete(c)}
                            id={`delete-challan-${c.challan_no}`}
                            aria-label={`Delete Challan ${c.challan_no}`}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="3 6 5 6 21 6" />
                              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                              <line x1="10" y1="11" x2="10" y2="17" />
                              <line x1="14" y1="11" x2="14" y2="17" />
                            </svg>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
                    {isEditOpen ? `Edit Challan ${form.challan_no}` : 'Create New Challan'}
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
                      value={isEditOpen ? form.challan_no : 'Auto-generated'}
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

                {/* Return Mode: Select Site dropdown (Positioned above Customer Name & Quotation Number) */}
                {form.challan_type === 'Return' && (
                  <div style={{ marginBottom: 14 }}>
                    <div className="um-form-group combobox-container" ref={returnSiteComboboxRef} style={{ position: 'relative' }}>
                      <label className="um-form-label" htmlFor="challan-return-select-site-input">
                        Select Site
                        <span className="required-badge">* Required</span>
                        {sitesLoading && (
                          <span style={{ fontSize: '0.74rem', color: '#0284c7', marginLeft: 8, fontWeight: 500, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <span className="spinner spinner-primary" style={{ width: 11, height: 11, borderWidth: 1.5 }} />
                            Loading sites...
                          </span>
                        )}
                      </label>

                      <div style={{ position: 'relative', width: '100%', display: 'flex', alignItems: 'center' }}>
                        <input
                          id="challan-return-select-site-input"
                          type="text"
                          role="combobox"
                          aria-autocomplete="list"
                          aria-expanded={returnSiteComboboxOpen}
                          aria-haspopup="listbox"
                          autoComplete="off"
                          className={`um-form-input no-icon ${formErrors.site_address ? 'has-error' : ''}`}
                          style={{
                            paddingRight: form.site_address ? '60px' : '36px',
                          }}
                          title={form.site_address || ''}
                          placeholder={
                            sitesLoading
                              ? "Loading sites..."
                              : allSitesList.length === 0
                              ? "No sites available"
                              : "Search or select site..."
                          }
                          value={form.site_address || ''}
                          onChange={handleReturnSiteChange}
                          onFocus={() => {
                            setReturnSiteComboboxOpen(true);
                            setReturnSiteHighlightedIndex(-1);
                          }}
                          onBlur={handleReturnSiteBlur}
                          onKeyDown={handleReturnSiteKeyDown}
                        />

                        <div style={{ position: 'absolute', right: '8px', display: 'flex', alignItems: 'center', gap: '2px' }}>
                          {form.site_address && (
                            <button
                              type="button"
                              className="combobox-clear-btn"
                              title="Clear site"
                              aria-label="Clear site"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                handleClearReturnSite(true);
                              }}
                              onClick={(e) => {
                                e.preventDefault();
                                handleClearReturnSite(true);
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
                            title={returnSiteComboboxOpen ? "Close list" : "Open site list"}
                            aria-label={returnSiteComboboxOpen ? "Close list" : "Open site list"}
                            tabIndex={-1}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setReturnSiteComboboxOpen((prev) => !prev);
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
                                transform: returnSiteComboboxOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                                transition: 'transform 0.15s ease',
                              }}
                            >
                              <polyline points="6 9 12 15 18 9" />
                            </svg>
                          </button>
                        </div>
                      </div>

                      {/* Dropdown Options List */}
                      {returnSiteComboboxOpen && (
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
                          {filteredReturnSites.length > 0 ? (
                            filteredReturnSites.map((siteItem, idx) => {
                              const isSelected = form.site_address?.trim() === siteItem.formattedAddress;
                              const isHighlighted = idx === returnSiteHighlightedIndex;

                              return (
                                <div
                                  key={siteItem.id || idx}
                                  role="option"
                                  aria-selected={isSelected}
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    handleSelectReturnSite(siteItem);
                                  }}
                                  onMouseEnter={() => setReturnSiteHighlightedIndex(idx)}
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
                                  <span style={{ wordBreak: 'break-word' }}>
                                    {siteItem.formattedAddress}
                                    {siteItem.raw?.party_name && (
                                      <span style={{ marginLeft: 8, fontSize: '0.78rem', color: '#64748b', fontWeight: 500 }}>
                                        ({siteItem.raw.party_name})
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
                              {sitesLoading ? (
                                <span>Loading sites...</span>
                              ) : allSitesList.length === 0 ? (
                                <span>No sites available. You can add sites in the Sites page.</span>
                              ) : (
                                <span>No matching site found.</span>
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
                )}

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
                                  setForm((prev) => ({
                                    ...prev,
                                    customer_name: '',
                                    customer_address: '',
                                    mobile_number: '',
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
                            {filteredPartyNames.length > 0 ? (
                              filteredPartyNames.map((partyName, idx) => {
                                const isSelected = form.customer_name?.trim().toLowerCase() === partyName.toLowerCase();
                                const isHighlighted = idx === highlightedIndex;

                                return (
                                  <div
                                    key={partyName}
                                    role="option"
                                    aria-selected={isSelected}
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      handleSelectParty(partyName);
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
                                      transition: 'background 0.1s ease',
                                    }}
                                  >
                                    <span>{partyName}</span>
                                    {isSelected && (
                                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                        <polyline points="20 6 9 17 4 12" />
                                      </svg>
                                    )}
                                  </div>
                                );
                              })
                            ) : (
                              <div style={{ padding: '12px 14px', textAlign: 'center', color: '#64748b', fontSize: '0.84rem' }}>
                                {partyNames.length === 0 && !partiesLoading ? (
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
                            {isEditOpen ? (form.quotation_number ? 'Assigned' : 'None') : (form.challan_type === 'Return' ? 'Disabled' : 'Optional')}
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
                              paddingRight: !isEditOpen && form.challan_type !== 'Return' && (form.quotation_number || quotationSearch) ? '60px' : '36px',
                              background: (isEditOpen || form.challan_type === 'Return') ? '#f8fafc' : '#ffffff',
                              cursor: (isEditOpen || form.challan_type === 'Return') ? 'not-allowed' : (quotationFetching ? 'not-allowed' : 'text'),
                              color: isEditOpen ? (form.quotation_number ? '#0369a1' : '#64748b') : (form.challan_type === 'Return' ? '#94a3b8' : undefined),
                              fontWeight: isEditOpen && form.quotation_number ? 600 : undefined,
                              borderColor: (isEditOpen || form.challan_type === 'Return') ? '#e2e8f0' : undefined,
                            }}
                            placeholder={
                              isEditOpen
                                ? (form.quotation_number ? "" : "None (Standalone Challan)")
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
                            {!isEditOpen && form.challan_type !== 'Return' && (form.quotation_number || quotationSearch) && !quotationFetching && (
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
                                aria-selected={!form.quotation_number}
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  handleSelectQuotationOption('');
                                }}
                                onMouseEnter={() => setQuotationHighlightedIndex(0)}
                                style={{
                                  padding: '8px 14px',
                                  fontSize: '0.86rem',
                                  color: !form.quotation_number ? '#1d4ed8' : '#334155',
                                  fontWeight: !form.quotation_number ? 600 : 400,
                                  background: quotationHighlightedIndex === 0 ? '#f1f5f9' : !form.quotation_number ? '#eff6ff' : 'transparent',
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
                                {!form.quotation_number && (
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                    <polyline points="20 6 9 17 4 12" />
                                  </svg>
                                )}
                              </div>
                            )}

                            {/* Filtered Quotations */}
                            {filteredQuotations.length > 0 ? (
                              filteredQuotations.map((q, idx) => {
                                const isSelected = String(form.quotation_number) === String(q.quotation_number);
                                const showNone = !quotationSearch.trim() || 'none'.includes(quotationSearch.trim().toLowerCase());
                                const itemIndex = showNone ? idx + 1 : idx;
                                const isHighlighted = itemIndex === quotationHighlightedIndex;

                                return (
                                  <div
                                    key={q.quotation_number}
                                    role="option"
                                    aria-selected={isSelected}
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      handleSelectQuotationOption(String(q.quotation_number));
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
                                      <span style={{ fontWeight: 600, color: '#0f172a' }}>{q.quotation_number}</span>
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

                    {/* Row 3: Site (Directly Below Customer Address) & Vehicle Number */}
                    <div className="um-form-grid-2" style={{ gap: 14, marginBottom: 18 }}>
                      {/* Site Address Combobox (Directly Below Customer Address) */}
                      <div className="um-form-group combobox-container" ref={siteComboboxRef} style={{ position: 'relative' }}>
                        <label className="um-form-label" htmlFor="challan-site-address-input">
                          Site Address
                          <span className="required-badge">* Required</span>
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
                                  if (isCreateOpen && form.challan_type === 'Return') {
                                    handleClearReturnSite(false);
                                  } else {
                                    setForm((prev) => ({ ...prev, site_address: '', site_id: null }));
                                    setSiteComboboxOpen(true);
                                    setSiteHighlightedIndex(-1);
                                  }
                                }}
                                onClick={(e) => {
                                  e.preventDefault();
                                  if (isCreateOpen && form.challan_type === 'Return') {
                                    handleClearReturnSite(false);
                                  } else {
                                    setForm((prev) => ({ ...prev, site_address: '', site_id: null }));
                                    setSiteComboboxOpen(true);
                                    setSiteHighlightedIndex(-1);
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
                        <label className="um-form-label">
                          Vehicle Number
                          <span className="optional-badge">Optional</span>
                        </label>
                        <input
                          type="text"
                          className="um-form-input no-icon"
                          placeholder=""
                          value={form.vehicle_no}
                          onChange={(e) => setForm({ ...form, vehicle_no: e.target.value })}
                          maxLength={30}
                        />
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
                          {!form.site_id && !form.site_address ? (
                            <div style={{ padding: '36px 16px', textAlign: 'center', color: '#64748b', fontSize: '0.88rem' }}>
                              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ margin: '0 auto 10px', display: 'block' }}>
                                <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                                <circle cx="12" cy="10" r="3" />
                              </svg>
                              <div style={{ fontWeight: 600, color: '#334155', marginBottom: 4 }}>Select a Site to Load Returnable Materials</div>
                              <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
                                Historical Taken and Return challans for the selected site will be retrieved automatically to compute outstanding balances.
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
                                This site currently has no outstanding materials with a positive balance available for return.
                              </div>
                            </div>
                          ) : (
                            <table className="quotation-items-table" style={{ width: '100%', minWidth: '700px', borderCollapse: 'collapse' }}>
                              <thead>
                                <tr>
                                  <th style={{ width: 44, textAlign: 'center' }}>#</th>
                                  <th style={{ minWidth: 200 }}>Material</th>
                                  <th style={{ width: 110, textAlign: 'center' }}>Taken Qty</th>
                                  <th style={{ width: 110, textAlign: 'center' }}>Return Qty</th>
                                  <th style={{ width: 110, textAlign: 'center' }}>Scrap Qty</th>
                                  <th style={{ minWidth: 160 }}>Remarks</th>
                                </tr>
                              </thead>
                              <tbody>
                                {items.map((it, idx) => {
                                  const takenQty = Number(it.taken_qty) || 0;
                                  const returnQtyNum = parseInt(it.return_qty, 10) || 0;
                                  const scrapQtyNum = parseInt(it.scrap_qty, 10) || 0;
                                  const isReturnOver = returnQtyNum > takenQty || returnQtyNum < 0;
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
                                          value={takenQty}
                                          title="Current outstanding balance eligible for return"
                                        />
                                      </td>

                                      {/* Return Qty */}
                                      <td>
                                        <input
                                          type="number"
                                          step="1"
                                          min="0"
                                          max={takenQty}
                                          className={`quotation-table-input ${isReturnOver ? 'has-error' : ''}`}
                                          style={{
                                            textAlign: 'center',
                                            fontWeight: 700,
                                            color: returnQtyNum > 0 ? '#1d4ed8' : '#64748b',
                                            backgroundColor: returnQtyNum > 0 ? '#eff6ff' : '#ffffff',
                                            borderColor: isReturnOver ? '#ef4444' : undefined,
                                          }}
                                          placeholder="0"
                                          value={it.return_qty ?? '0'}
                                          onChange={(e) => {
                                            const val = e.target.value;
                                            setItems((prev) => {
                                              const next = [...prev];
                                              next[idx] = { ...next[idx], return_qty: val };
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
                                          placeholder="0"
                                          value={it.scrap_qty ?? '0'}
                                          onChange={(e) => {
                                            const val = e.target.value;
                                            setItems((prev) => {
                                              const next = [...prev];
                                              next[idx] = { ...next[idx], scrap_qty: val };
                                              return next;
                                            });
                                          }}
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
                                    value={it.qty ?? '1'}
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
                    Challan {activeChallan.challan_no}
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
                        {activeChallan.challan_no}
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
                      <span className="challan-view-label">Quotation Ref</span>
                      <span className="challan-view-val">
                        {activeChallan.quotation_number ? activeChallan.quotation_number : 'None'}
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
                Are you sure you want to delete <strong>Challan {activeChallan.challan_no}</strong> for customer <strong>&quot;{activeChallan.customer_name}&quot;</strong>?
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

