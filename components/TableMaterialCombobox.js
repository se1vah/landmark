'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';

/**
 * Searchable Material Combobox for Table Rows
 * - Dynamic filtering as user types
 * - Portal rendering to avoid table overflow clipping
 * - Clear (X) icon to reset selection and row values
 * - Chevron toggle icon (Up/Down)
 * - Full keyboard navigation (ArrowDown, ArrowUp, Enter, Escape)
 * - Independent state for each table row
 */
export default function TableMaterialCombobox({
  value,
  materialName,
  materials = [],
  materialsLoading = false,
  onChange,
  placeholder = "Search material...",
  disabled = false,
  required = false,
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
    if (!matId) {
      onChange('');
      setQuery('');
      setIsOpen(true);
      setHighlightedIndex(-1);
      return;
    }
    onChange(String(matId));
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
    <div ref={containerRef} style={{ position: 'relative', width: '100%', minWidth: '190px' }}>
      <div style={{ position: 'relative', width: '100%', display: 'flex', alignItems: 'center' }}>
        <input
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isOpen}
          autoComplete="off"
          disabled={disabled}
          required={required}
          className="quotation-table-input"
          style={{
            paddingRight: (value || query) ? '54px' : '28px',
            fontSize: '0.86rem',
            height: '36px',
            background: disabled ? '#f8fafc' : '#ffffff',
            cursor: disabled ? 'not-allowed' : 'text',
          }}
          placeholder={materialsLoading ? 'Loading materials...' : placeholder}
          value={query}
          onChange={(e) => {
            if (disabled) return;
            setQuery(e.target.value);
            setIsOpen(true);
            setHighlightedIndex(0);
          }}
          onFocus={() => {
            if (disabled) return;
            setIsOpen(true);
            setHighlightedIndex(-1);
          }}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
        />

        <div style={{ position: 'absolute', right: '4px', display: 'flex', alignItems: 'center', gap: '2px' }}>
          {/* Clear (X) icon - positioned before chevron icons */}
          {!disabled && (value || query) && (
            <button
              type="button"
              className="combobox-clear-btn"
              title="Clear material selection"
              aria-label="Clear material selection"
              onMouseDown={(e) => {
                e.preventDefault();
                handleSelect('');
              }}
              style={{
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                padding: '3px',
                color: '#94a3b8',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: '4px',
                transition: 'color 0.15s ease',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.color = '#ef4444')}
              onMouseLeave={(e) => (e.currentTarget.style.color = '#94a3b8')}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          )}

          {/* Toggle Chevron (Up / Down) icon */}
          <button
            type="button"
            className="combobox-toggle-btn"
            title={isOpen ? "Close list" : "Open material list"}
            aria-label={isOpen ? "Close list" : "Open material list"}
            tabIndex={-1}
            disabled={disabled}
            onMouseDown={(e) => {
              e.preventDefault();
              if (!disabled) {
                setIsOpen((prev) => !prev);
              }
            }}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: disabled ? 'not-allowed' : 'pointer',
              padding: '3px',
              color: '#64748b',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: '4px',
              transition: 'color 0.15s ease',
            }}
            onMouseEnter={(e) => {
              if (!disabled) e.currentTarget.style.color = '#1e293b';
            }}
            onMouseLeave={(e) => {
              if (!disabled) e.currentTarget.style.color = '#64748b';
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

      {/* Portal Dropdown Menu */}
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
