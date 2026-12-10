'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { formatDisplayDateTime } from '@/lib/dateTime';
import TablePaginationBar from '@/components/TablePaginationBar';

function formatTableLabel(name) {
  if (!name) return '-';
  return String(name)
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function formatModifiedId(row) {
  if (!row) return '-';
  if (row.display_row_id !== null && row.display_row_id !== undefined && row.display_row_id !== '') {
    return String(row.display_row_id);
  }
  if (row.table_name === 'invoices' && row.row_id !== null && row.row_id !== undefined && row.row_id !== '') {
    return `INV${String(row.row_id).padStart(4, '0')}`;
  }
  return row.row_id ?? '-';
}

function getActionBadgeStyle(action) {
  switch (action) {
    case 'Create':
      return {
        backgroundColor: '#ecfdf5',
        color: '#047857',
        border: '1px solid #a7f3d0',
      };
    case 'Update':
      return {
        backgroundColor: '#eff6ff',
        color: '#1d4ed8',
        border: '1px solid #bfdbfe',
      };
    case 'Delete':
      return {
        backgroundColor: '#fef2f2',
        color: '#b91c1c',
        border: '1px solid #fecaca',
      };
    default:
      return {
        backgroundColor: '#f8fafc',
        color: '#475569',
        border: '1px solid #e2e8f0',
      };
  }
}

export default function ActivityHistoryView() {
  const [records, setRecords] = useState([]);
  const [totalItems, setTotalItems] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [tableNameFilter, setTableNameFilter] = useState('ALL');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [createdByFilter, setCreatedByFilter] = useState('ALL');
  const [createdDateFilter, setCreatedDateFilter] = useState('');

  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [filterOptions, setFilterOptions] = useState({
    tableNames: [],
    actions: ['Create', 'Update', 'Delete'],
    createdByList: [],
  });

  const abortRef = useRef(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setCurrentPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchActivityHistory = useCallback(async () => {
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      params.set('page', String(currentPage));
      params.set('pageSize', String(pageSize));
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (tableNameFilter && tableNameFilter !== 'ALL') params.set('table_name', tableNameFilter);
      if (actionFilter && actionFilter !== 'ALL') params.set('action', actionFilter);
      if (createdByFilter && createdByFilter !== 'ALL') params.set('created_by', createdByFilter);
      if (createdDateFilter) params.set('created_date', createdDateFilter);

      const res = await fetch(`/api/activity-history?${params.toString()}`, {
        cache: 'no-store',
        signal: controller.signal,
      });

      const rawText = await res.text();
      let data = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }

      if (!data) {
        if (res.redirected && res.url && res.url.includes('/login')) {
          window.location.href = '/login';
          return;
        }
        throw new Error(`Unable to load activity history (HTTP ${res.status}). Please refresh the page or restart the app server.`);
      }

      if (!res.ok || !data.success) {
        throw new Error(data.message || data.error || 'Failed to load activity history');
      }

      setRecords(Array.isArray(data.records) ? data.records : []);
      setTotalItems(Number(data.totalItems) || 0);
      if (data.filterOptions) {
        setFilterOptions({
          tableNames: Array.isArray(data.filterOptions.tableNames) ? data.filterOptions.tableNames : [],
          actions: Array.isArray(data.filterOptions.actions) && data.filterOptions.actions.length > 0
            ? data.filterOptions.actions
            : ['Create', 'Update', 'Delete'],
          createdByList: Array.isArray(data.filterOptions.createdByList) ? data.filterOptions.createdByList : [],
        });
      }
    } catch (err) {
      if (err.name === 'AbortError') return;
      console.error('Fetch activity history error:', err);
      setError(err.message || 'Unable to fetch activity history');
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [
    currentPage,
    pageSize,
    debouncedSearch,
    tableNameFilter,
    actionFilter,
    createdByFilter,
    createdDateFilter,
  ]);

  useEffect(() => {
    fetchActivityHistory();
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [fetchActivityHistory]);

  const handleResetFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setTableNameFilter('ALL');
    setActionFilter('ALL');
    setCreatedByFilter('ALL');
    setCreatedDateFilter('');
    setCurrentPage(1);
  };

  const hasActiveFilters = Boolean(
    searchInput.trim() ||
    tableNameFilter !== 'ALL' ||
    actionFilter !== 'ALL' ||
    createdByFilter !== 'ALL' ||
    createdDateFilter
  );

  return (
    <div className="ps-management-container">
      <section className="ps-table-section" aria-labelledby="activity-history-heading">
        <div className="ps-section-top-block" style={{ gap: 10 }}>
          {/* Header Section */}
          <div className="saas-page-header">
            <div className="saas-page-header-left">
              <div className="ps-title-row">
                <div className="ps-icon-badge" style={{ background: '#eff6ff', color: '#1d63eb' }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10" />
                    <polyline points="12 6 12 12 16 14" />
                  </svg>
                </div>
                <h2 id="activity-history-heading" className="ps-section-title">
                  <span>Activity History</span>
                  <span className="saas-count-pill">{totalItems}</span>
                </h2>
              </div>

              <p className="ps-instruction-text">
                Track all Create, Update, and Delete actions across modules in chronological order.
              </p>
            </div>

            <button
              type="button"
              className="saas-reset-btn"
              onClick={fetchActivityHistory}
              disabled={loading}
              title="Refresh activity history"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                <path d="M3 3v5h5" />
                <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                <path d="M16 16h5v5" />
              </svg>
              <span>Refresh</span>
            </button>
          </div>

          {error && (
            <div
              role="alert"
              style={{
                backgroundColor: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#b91c1c',
                borderRadius: '10px',
                padding: '10px 14px',
                fontSize: '0.875rem',
                fontWeight: 500,
              }}
            >
              {error}
            </div>
          )}

          {/* Search & Reset Row */}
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
                placeholder="Search Activity History (ID, Table Name, Modified ID, Action, Created By)..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                aria-label="Search activity history"
              />
              {searchInput && (
                <button
                  type="button"
                  className="um-search-clear-btn"
                  onClick={() => {
                    setSearchInput('');
                    setDebouncedSearch('');
                    setCurrentPage(1);
                  }}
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
              onClick={handleResetFilters}
              disabled={!hasActiveFilters}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                <path d="M3 3v5h5" />
              </svg>
              <span>Reset</span>
            </button>
          </div>

          {/* Column Filters Strip */}
          <div className="saas-filters-grid" style={{ marginBottom: 0 }}>
        <div className="saas-filter-field">
          <label htmlFor="ah-table-filter">Table Name</label>
          <select
            id="ah-table-filter"
            className="um-form-input"
            value={tableNameFilter}
            onChange={(e) => {
              setTableNameFilter(e.target.value);
              setCurrentPage(1);
            }}
          >
            <option value="ALL">All Tables</option>
            {filterOptions.tableNames.map((tbl) => (
              <option key={tbl} value={tbl}>
                {formatTableLabel(tbl)} ({tbl})
              </option>
            ))}
          </select>
        </div>

        <div className="saas-filter-field">
          <label htmlFor="ah-action-filter">Action</label>
          <select
            id="ah-action-filter"
            className="um-form-input"
            value={actionFilter}
            onChange={(e) => {
              setActionFilter(e.target.value);
              setCurrentPage(1);
            }}
          >
            <option value="ALL">All Actions</option>
            {filterOptions.actions.map((act) => (
              <option key={act} value={act}>
                {act}
              </option>
            ))}
          </select>
        </div>

        <div className="saas-filter-field">
          <label htmlFor="ah-created-by-filter">Created By</label>
          <select
            id="ah-created-by-filter"
            className="um-form-input"
            value={createdByFilter}
            onChange={(e) => {
              setCreatedByFilter(e.target.value);
              setCurrentPage(1);
            }}
          >
            <option value="ALL">All Users</option>
            {filterOptions.createdByList.map((user) => (
              <option key={user} value={user}>
                {user}
              </option>
            ))}
          </select>
        </div>

        <div className="saas-filter-field">
          <label htmlFor="ah-date-filter">Created At</label>
          <input
            id="ah-date-filter"
            type="date"
            className="um-form-input"
            value={createdDateFilter}
            onChange={(e) => {
              setCreatedDateFilter(e.target.value);
              setCurrentPage(1);
            }}
          />
        </div>
          </div>
        </div>

        {/* Table Card */}
        <div className="ps-fixed-table-card">
          {loading ? (
            <div className="um-loading-state">
              <div className="spinner spinner-primary" style={{ width: 28, height: 28 }} />
              <span>Loading activity history...</span>
            </div>
        ) : records.length === 0 ? (
          <div className="um-empty-state" style={{ padding: '48px 20px' }}>
            <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ color: '#94a3b8', marginBottom: '12px' }}>
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
            <h3 style={{ margin: '0 0 6px', fontSize: '1rem', fontWeight: 600, color: '#0f172a' }}>
              No activity records found
            </h3>
            <p style={{ margin: 0, color: '#64748b', fontSize: '0.875rem' }}>
              {hasActiveFilters
                ? 'Try clearing or adjusting your search query and column filters.'
                : 'Audit trail events will appear here after records are created, updated, or deleted.'}
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="saas-desktop-table-wrap">
              <table className="um-table">
                <thead>
                  <tr>
                    <th style={{ width: '90px' }}>ID</th>
                    <th>Table Name</th>
                    <th style={{ width: '130px' }}>Modified ID</th>
                    <th style={{ width: '130px' }}>Action</th>
                    <th>Created By</th>
                    <th style={{ width: '210px' }}>Created At</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <span className="saas-id-badge">#{row.id}</span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                          <span style={{ fontWeight: 600, color: '#0f172a' }}>
                            {formatTableLabel(row.table_name)}
                          </span>
                          <span style={{ fontSize: '0.75rem', color: '#64748b', fontFamily: 'monospace' }}>
                            {row.table_name}
                          </span>
                        </div>
                      </td>
                      <td>
                        <span style={{ fontWeight: 600, color: '#334155', fontFamily: 'monospace' }}>
                          {formatModifiedId(row)}
                        </span>
                      </td>
                      <td>
                        <span
                          style={{
                            ...getActionBadgeStyle(row.action),
                            display: 'inline-flex',
                            alignItems: 'center',
                            padding: '4px 10px',
                            borderRadius: '999px',
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            lineHeight: 1.2,
                          }}
                        >
                          {row.action}
                        </span>
                      </td>
                      <td>
                        <span style={{ fontWeight: 500, color: '#1e293b' }}>
                          {row.created_by || '-'}
                        </span>
                      </td>
                      <td style={{ whiteSpace: 'nowrap', color: '#475569' }}>
                        {formatDisplayDateTime(row.created_at) || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="saas-mobile-cards-list" style={{ padding: '12px' }}>
              {records.map((row) => (
                <div key={row.id} className="saas-mobile-card">
                  <div className="saas-mobile-card-top">
                    <span className="saas-id-badge">#{row.id}</span>
                    <span
                      style={{
                        ...getActionBadgeStyle(row.action),
                        display: 'inline-flex',
                        alignItems: 'center',
                        padding: '4px 10px',
                        borderRadius: '999px',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                      }}
                    >
                      {row.action}
                    </span>
                  </div>
                  <div className="saas-mobile-card-meta">
                    <div className="saas-mobile-meta-row">
                      <strong>Table Name:</strong> {formatTableLabel(row.table_name)} ({row.table_name})
                    </div>
                    <div className="saas-mobile-meta-row">
                      <strong>Modified ID:</strong> {formatModifiedId(row)}
                    </div>
                    <div className="saas-mobile-meta-row">
                      <strong>Created By:</strong> {row.created_by || '-'}
                    </div>
                    <div className="saas-mobile-meta-row">
                      <strong>Created At:</strong> {formatDisplayDateTime(row.created_at) || '-'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        <TablePaginationBar
          totalItems={totalItems}
          currentPage={currentPage}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setCurrentPage(1);
          }}
          itemLabel="activities"
        />
      </div>
      </section>
    </div>
  );
}
