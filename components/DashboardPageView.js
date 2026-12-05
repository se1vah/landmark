'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import ToastNotification from '@/components/ToastNotification';

export default function DashboardPageView() {
  // ==========================================
  // STATE: RAW API DATA
  // ==========================================
  const [materials, setMaterials] = useState([]);
  const [sites, setSites] = useState([]);
  const [takenItems, setTakenItems] = useState([]);
  const [returnChallans, setReturnChallans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Site Detail Modal state
  const [selectedSiteRow, setSelectedSiteRow] = useState(null);

  // Toast Notification state
  const [notification, setNotification] = useState(null);
  const showToast = (message, type = 'success') => {
    setNotification({ type, message });
    setTimeout(() => {
      setNotification((curr) => (curr?.message === message ? null : curr));
    }, 4500);
  };

  // ==========================================
  // DATA FETCHING: REUSE EXISTING APIS
  // - /api/materials?sort=id_asc (dynamic material columns)
  // - /api/sites (site names)
  // - /api/challan-items?challan_type=Taken (taken quantities)
  // - /api/challans?challan_type=Return&include_items=1 (return_items quantities)
  // ==========================================
  const fetchDashboardData = useCallback(async () => {
    try {
      setLoading(true);
      const [matRes, siteRes, takenRes, returnRes] = await Promise.all([
        fetch('/api/materials?sort=id_asc', { cache: 'no-store' }),
        fetch('/api/sites', { cache: 'no-store' }),
        fetch('/api/challan-items?challan_type=Taken', { cache: 'no-store' }),
        fetch('/api/challans?challan_type=Return&include_items=1', { cache: 'no-store' }),
      ]);

      const [matData, siteData, takenData, returnData] = await Promise.all([
        matRes.json(),
        siteRes.json(),
        takenRes.json(),
        returnRes.json(),
      ]);

      if (matData.success && Array.isArray(matData.materials)) {
        setMaterials(matData.materials);
      }
      if (siteData.success && Array.isArray(siteData.sites)) {
        setSites(siteData.sites);
      }
      if (takenData.success && Array.isArray(takenData.items)) {
        setTakenItems(takenData.items);
      }
      if (returnData.success && Array.isArray(returnData.challans)) {
        setReturnChallans(returnData.challans);
      }

      if (!matData.success || !siteData.success || !takenData.success || !returnData.success) {
        showToast('Some dashboard data could not be loaded completely.', 'error');
      }
    } catch (err) {
      console.error('Error loading dashboard stock data:', err);
      showToast('Network error while loading site-wise material stock.', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  // Helper: clean site display name (matches "Issued To" reference layout)
  const formatSiteName = useCallback((siteObj, fallbackAddr1, fallbackPlace) => {
    const addr1 = (siteObj?.site_address1 || fallbackAddr1 || '').trim();
    const place = (siteObj?.place || fallbackPlace || '').trim();
    if (addr1 && place && !addr1.toLowerCase().includes(place.toLowerCase())) {
      return `${addr1}, ${place}`;
    }
    return addr1 || place || 'Unknown Site';
  }, []);

  // ==========================================
  // DYNAMIC MATERIAL COLUMNS
  // ==========================================
  const displayColumnsMaterials = useMemo(() => {
    const seen = new Set();
    const cols = [];

    materials.forEach((m) => {
      const id = Number(m.id);
      if (id && !seen.has(id)) {
        seen.add(id);
        cols.push({ id, material_name: m.material_name });
      }
    });

    takenItems.forEach((it) => {
      const id = Number(it.material_id);
      if (id && !seen.has(id)) {
        seen.add(id);
        cols.push({ id, material_name: it.material_name || `Material #${id}` });
      }
    });

    return cols;
  }, [materials, takenItems]);

  // ==========================================
  // AGGREGATE TAKEN & RETURNED QUANTITIES BY (site_id, material_id)
  // Available Quantity = Total Taken Quantity - Total Returned Quantity
  // ==========================================
  const { siteStockRows, summaryTotals } = useMemo(() => {
    const siteMetaMap = new Map();
    sites.forEach((s) => {
      siteMetaMap.set(Number(s.id), s);
    });

    // Map<siteId, { site_id, site_name, party_name, materialsMap: Map<materialId, { material_id, material_name, taken, returned, available, hasActivity }> }>
    const siteMap = new Map();

    const ensureSiteEntry = (siteId, fallbackAddr1 = '', fallbackPlace = '', fallbackParty = '') => {
      const sId = Number(siteId);
      if (!sId || isNaN(sId)) return null;
      if (!siteMap.has(sId)) {
        const meta = siteMetaMap.get(sId);
        siteMap.set(sId, {
          site_id: sId,
          site_name: formatSiteName(meta, fallbackAddr1, fallbackPlace),
          party_name: (meta?.party_name || fallbackParty || '').trim(),
          materialsMap: new Map(),
        });
      }
      return siteMap.get(sId);
    };

    const ensureMaterialEntry = (siteEntry, materialId, materialName) => {
      const mId = Number(materialId);
      if (!mId || isNaN(mId)) return null;
      if (!siteEntry.materialsMap.has(mId)) {
        siteEntry.materialsMap.set(mId, {
          material_id: mId,
          material_name: materialName || `Material #${mId}`,
          taken: 0,
          returned: 0,
          available: 0,
          hasActivity: false,
        });
      }
      return siteEntry.materialsMap.get(mId);
    };

    // 1. Group Taken quantities from challan_items by site_id + material_id
    takenItems.forEach((it) => {
      const siteEntry = ensureSiteEntry(it.site_id, it.site_address1, it.place, it.customer_name);
      if (!siteEntry) return;
      const matEntry = ensureMaterialEntry(siteEntry, it.material_id, it.material_name);
      if (!matEntry) return;

      matEntry.taken += Number(it.qty) || 0;
      matEntry.hasActivity = true;
    });

    // 2. Group Returned quantities from return_items (via Return challans) by site_id + material_id
    returnChallans.forEach((ch) => {
      const siteEntry = ensureSiteEntry(ch.site_id, ch.site_address1, ch.place, ch.party_name || ch.customer_name);
      if (!siteEntry) return;

      const items = Array.isArray(ch.items) ? ch.items : [];
      items.forEach((it) => {
        const matEntry = ensureMaterialEntry(siteEntry, it.material_id, it.material_name);
        if (!matEntry) return;

        matEntry.returned += Number(it.qty) || 0;
        matEntry.hasActivity = true;
      });
    });

    let grandTaken = 0;
    let grandReturned = 0;
    let grandAvailable = 0;

    // 3. Calculate Available = Total Taken - Total Returned for every (site_id, material_id)
    const rows = Array.from(siteMap.values())
      .sort((a, b) => a.site_id - b.site_id)
      .map((siteEntry) => {
        let siteTakenTotal = 0;
        let siteReturnedTotal = 0;
        let siteAvailableTotal = 0;
        const availableByMaterialId = {};
        const breakdown = [];

        siteEntry.materialsMap.forEach((m) => {
          m.available = m.taken - m.returned;
          availableByMaterialId[m.material_id] = m;
          siteTakenTotal += m.taken;
          siteReturnedTotal += m.returned;
          siteAvailableTotal += m.available;
          breakdown.push({ ...m });
        });

        // Sort modal breakdown cleanly following table column order
        const orderIndex = new Map(displayColumnsMaterials.map((col, i) => [col.id, i]));
        breakdown.sort((a, b) => {
          const ia = orderIndex.has(a.material_id) ? orderIndex.get(a.material_id) : 9999;
          const ib = orderIndex.has(b.material_id) ? orderIndex.get(b.material_id) : 9999;
          return ia - ib;
        });

        grandTaken += siteTakenTotal;
        grandReturned += siteReturnedTotal;
        grandAvailable += siteAvailableTotal;

        return {
          site_id: siteEntry.site_id,
          site_name: siteEntry.site_name,
          party_name: siteEntry.party_name,
          availableByMaterialId,
          breakdown,
          total_taken: siteTakenTotal,
          total_returned: siteReturnedTotal,
          total_available: siteAvailableTotal,
        };
      });

    return {
      siteStockRows: rows,
      summaryTotals: {
        sitesCount: rows.length,
        grandTaken,
        grandReturned,
        grandAvailable,
      },
    };
  }, [sites, takenItems, returnChallans, formatSiteName, displayColumnsMaterials]);

  // Filter rows by search query
  const filteredSiteRows = useMemo(() => {
    if (!search.trim()) return siteStockRows;
    const q = search.toLowerCase().trim();
    return siteStockRows.filter((row) => {
      const sName = (row.site_name || '').toLowerCase();
      const pName = (row.party_name || '').toLowerCase();
      const matMatch = row.breakdown.some(
        (m) => (m.material_name || '').toLowerCase().includes(q) && (m.taken > 0 || m.returned > 0)
      );
      return sName.includes(q) || pName.includes(q) || matMatch;
    });
  }, [siteStockRows, search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredSiteRows.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);

  const paginatedRows = useMemo(() => {
    const start = (safeCurrentPage - 1) * pageSize;
    return filteredSiteRows.slice(start, start + pageSize);
  }, [filteredSiteRows, safeCurrentPage, pageSize]);

  // Total Qty per material column across filtered sites (Available Quantity sum)
  const totalAvailableByMaterialId = useMemo(() => {
    const totals = {};
    displayColumnsMaterials.forEach((col) => {
      totals[col.id] = 0;
    });
    filteredSiteRows.forEach((row) => {
      Object.entries(row.availableByMaterialId).forEach(([matId, info]) => {
        totals[Number(matId)] = (totals[Number(matId)] || 0) + (Number(info.available) || 0);
      });
    });
    return totals;
  }, [displayColumnsMaterials, filteredSiteRows]);

  return (
    <div className="ps-management-container">
      {/* Toast Notification */}
      <ToastNotification notification={notification} onClose={() => setNotification(null)} />

      {/* SITE-WISE MATERIAL STOCK DASHBOARD */}
      <section className="ps-table-section ps-single-table-section" aria-labelledby="dashboard-stock-heading">
        <div className="ps-section-top-block">
          {/* Header Row: Title + Compact Summary Pills + Refresh */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div className="ps-title-row">
              <div className="ps-icon-badge" style={{ background: '#eff6ff', color: '#2563eb' }}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="7" height="7" />
                  <rect x="14" y="3" width="7" height="7" />
                  <rect x="14" y="14" width="7" height="7" />
                  <rect x="3" y="14" width="7" height="7" />
                </svg>
              </div>
              <h2 id="dashboard-stock-heading" className="ps-section-title">
                Site-Wise Material Stock ({siteStockRows.length})
              </h2>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span
                style={{
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  color: '#0369a1',
                  background: '#f0f9ff',
                  border: '1px solid #bae6fd',
                  borderRadius: 999,
                  padding: '4px 10px',
                }}
              >
                Taken: <strong>{summaryTotals.grandTaken}</strong>
              </span>
              <span
                style={{
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  color: '#b45309',
                  background: '#fffbeb',
                  border: '1px solid #fde68a',
                  borderRadius: 999,
                  padding: '4px 10px',
                }}
              >
                Returned: <strong>{summaryTotals.grandReturned}</strong>
              </span>
              <span
                style={{
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  color: '#047857',
                  background: '#ecfdf5',
                  border: '1px solid #a7f3d0',
                  borderRadius: 999,
                  padding: '4px 10px',
                }}
              >
                Available: <strong>{summaryTotals.grandAvailable}</strong>
              </span>

              <button
                type="button"
                className="btn-secondary"
                onClick={fetchDashboardData}
                disabled={loading}
                id="refresh-dashboard-stock-btn"
                style={{
                  height: 33,
                  padding: '0 12px',
                  fontSize: '0.82rem',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  borderRadius: 8,
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#334155',
                  fontWeight: 600,
                  cursor: loading ? 'not-allowed' : 'pointer',
                }}
                title="Refresh site-wise stock balances"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="23 4 23 10 17 10" />
                  <polyline points="1 20 1 14 7 14" />
                  <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
                </svg>
                <span>Refresh</span>
              </button>
            </div>
          </div>

          <p className="ps-instruction-text">
            Current available material balance across all sites (Total Taken Qty − Total Returned Qty). Click any site row to inspect Taken vs Returned breakdown.
          </p>

          {/* Search Bar */}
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
                placeholder="Search Site Name (Issued To), Party, or Material..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search Site-Wise Material Stock"
                id="dashboard-stock-search-input"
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
          </div>
        </div>

        {/* Main Matrix Table Card */}
        <div className="ps-fixed-table-card">
          {loading ? (
            <div className="um-loading-state">
              <div className="spinner spinner-primary" style={{ width: 28, height: 28 }} />
              <span>Calculating site-wise material stock balances...</span>
            </div>
          ) : filteredSiteRows.length === 0 ? (
            <div className="um-empty-state">
              <div className="um-empty-icon-wrap" style={{ background: '#eff6ff', color: '#2563eb' }}>
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="7" height="7" />
                  <rect x="14" y="3" width="7" height="7" />
                  <rect x="14" y="14" width="7" height="7" />
                  <rect x="3" y="14" width="7" height="7" />
                </svg>
              </div>
              <h3 className="um-empty-title">
                {search ? 'No sites match your search' : 'No site material challans recorded yet'}
              </h3>
              <p className="um-empty-desc">
                {search
                  ? `No site stock balances matching "${search}".`
                  : 'Create Taken and Return challans in the Challan page to view live site-wise material balances here.'}
              </p>
            </div>
          ) : (
            <>
              <div className="ps-table-scroll-container">
                <table className="um-table" id="dashboard-site-stock-table" style={{ borderCollapse: 'separate', borderSpacing: 0 }}>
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
                          minWidth: 200,
                          position: 'sticky',
                          left: 56,
                          zIndex: 20,
                          background: '#f8fafc',
                          borderRight: '1px solid #cbd5e1',
                        }}
                      >
                        Issued To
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
                    </tr>
                  </thead>

                  <tbody>
                    {paginatedRows.map((row, idx) => {
                      const serialNo = (safeCurrentPage - 1) * pageSize + idx + 1;
                      return (
                        <tr
                          key={row.site_id}
                          className="ps-table-row"
                          id={`dashboard-site-row-${row.site_id}`}
                          onClick={() => setSelectedSiteRow(row)}
                          style={{ cursor: 'pointer' }}
                          title="Click to inspect Total Taken, Total Returned, and Available Qty breakdown"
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

                          {/* Issued To (Site Name) */}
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
                            {row.site_name}
                          </td>

                          {/* Dynamic Material Available Balances */}
                          {displayColumnsMaterials.map((mat) => {
                            const info = row.availableByMaterialId[mat.id];
                            const hasActivity = Boolean(info?.hasActivity);
                            const available = info ? info.available : 0;

                            return (
                              <td
                                key={mat.id}
                                title={
                                  hasActivity
                                    ? `${mat.material_name} — Taken: ${info.taken} | Returned: ${info.returned} | Available: ${available}`
                                    : undefined
                                }
                                style={{
                                  textAlign: 'center',
                                  fontWeight: hasActivity ? (available > 0 ? 700 : 500) : 400,
                                  color: hasActivity
                                    ? available > 0
                                      ? '#1e293b'
                                      : available < 0
                                        ? '#dc2626'
                                        : '#64748b'
                                    : '#cbd5e1',
                                  fontFamily: 'monospace, var(--font-sans)',
                                  borderRight: '1px solid #f1f5f9',
                                }}
                              >
                                {hasActivity ? available : ''}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>

                  {/* Total Qty Footer Row */}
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
                        Total Qty
                      </td>
                      {displayColumnsMaterials.map((mat) => {
                        const totalVal = totalAvailableByMaterialId[mat.id] || 0;
                        return (
                          <td
                            key={mat.id}
                            style={{
                              textAlign: 'center',
                              padding: '8px 10px',
                              fontWeight: 800,
                              color: totalVal > 0 ? '#047857' : '#94a3b8',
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
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* Footer Pagination */}
              <div
                className="um-table-footer"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 10,
                }}
              >
                <span>
                  Showing {(safeCurrentPage - 1) * pageSize + 1}–{Math.min(safeCurrentPage * pageSize, filteredSiteRows.length)} of{' '}
                  <strong>{filteredSiteRows.length}</strong> site{filteredSiteRows.length === 1 ? '' : 's'}
                </span>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.76rem' }}>
                    Rows:
                    <select
                      value={pageSize}
                      onChange={(e) => setPageSize(Number(e.target.value))}
                      style={{
                        padding: '2px 6px',
                        borderRadius: 4,
                        border: '1px solid #cbd5e1',
                        background: '#ffffff',
                        fontSize: '0.76rem',
                        color: '#334155',
                      }}
                    >
                      <option value={10}>10</option>
                      <option value={25}>25</option>
                      <option value={50}>50</option>
                      <option value={100}>100</option>
                    </select>
                  </label>

                  {totalPages > 1 && (
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        disabled={safeCurrentPage <= 1}
                        style={{
                          padding: '2px 8px',
                          borderRadius: 4,
                          border: '1px solid #cbd5e1',
                          background: '#ffffff',
                          color: safeCurrentPage <= 1 ? '#94a3b8' : '#334155',
                          cursor: safeCurrentPage <= 1 ? 'not-allowed' : 'pointer',
                          fontSize: '0.76rem',
                          fontWeight: 600,
                        }}
                      >
                        Prev
                      </button>
                      <span style={{ fontSize: '0.76rem', fontWeight: 600 }}>
                        {safeCurrentPage} / {totalPages}
                      </span>
                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        disabled={safeCurrentPage >= totalPages}
                        style={{
                          padding: '2px 8px',
                          borderRadius: 4,
                          border: '1px solid #cbd5e1',
                          background: '#ffffff',
                          color: safeCurrentPage >= totalPages ? '#94a3b8' : '#334155',
                          cursor: safeCurrentPage >= totalPages ? 'not-allowed' : 'pointer',
                          fontSize: '0.76rem',
                          fontWeight: 600,
                        }}
                      >
                        Next
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </section>

      {/* ========================================== */}
      {/* MODAL: SITE MATERIAL BALANCE BREAKDOWN     */}
      {/* ========================================== */}
      {selectedSiteRow && (
        <div
          className="um-modal-backdrop"
          onClick={() => setSelectedSiteRow(null)}
        >
          <div
            className="um-modal-dialog modal-challan"
            style={{ maxWidth: '760px' }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="site-stock-breakdown-title"
          >
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon" style={{ background: '#eff6ff', color: '#2563eb' }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                    <circle cx="12" cy="10" r="3" />
                  </svg>
                </div>
                <div>
                  <h3 id="site-stock-breakdown-title" className="um-modal-title">
                    {selectedSiteRow.site_name}
                  </h3>
                  <p className="um-modal-subtitle">
                    {selectedSiteRow.party_name ? `Party: ${selectedSiteRow.party_name} — ` : ''}
                    Site-wise Material Balance (Taken − Returned)
                  </p>
                </div>
              </div>

              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => setSelectedSiteRow(null)}
                aria-label="Close dialog"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <div className="um-modal-body" style={{ padding: '18px 22px', gap: 14 }}>
              <div className="quotation-items-container" style={{ margin: 0 }}>
                <div className="quotation-items-header">
                  <div className="quotation-items-title">
                    <span>Material Balance Breakdown ({selectedSiteRow.breakdown.length})</span>
                  </div>
                </div>
                <div className="quotation-items-table-wrap" style={{ maxHeight: '360px' }}>
                  <table className="quotation-items-table" style={{ minWidth: '100%' }}>
                    <thead>
                      <tr>
                        <th style={{ width: 52, textAlign: 'center' }}>S.No</th>
                        <th>Material Name</th>
                        <th style={{ width: 130, textAlign: 'center' }}>Total Taken Qty</th>
                        <th style={{ width: 140, textAlign: 'center' }}>Total Returned Qty</th>
                        <th style={{ width: 130, textAlign: 'center' }}>Available Qty</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedSiteRow.breakdown.map((m, idx) => (
                        <tr key={m.material_id}>
                          <td style={{ textAlign: 'center', color: '#64748b' }}>{idx + 1}</td>
                          <td style={{ fontWeight: 600 }}>{m.material_name}</td>
                          <td style={{ textAlign: 'center', fontWeight: 600, color: '#0369a1' }}>{m.taken}</td>
                          <td style={{ textAlign: 'center', fontWeight: 600, color: '#b45309' }}>{m.returned}</td>
                          <td
                            style={{
                              textAlign: 'center',
                              fontWeight: 800,
                              color: m.available > 0 ? '#047857' : m.available < 0 ? '#dc2626' : '#64748b',
                            }}
                          >
                            {m.available}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr style={{ background: '#f8fafc', fontWeight: 700, borderTop: '2px solid #e2e8f0' }}>
                        <td colSpan={2} style={{ textAlign: 'right', padding: '8px 14px', color: '#475569' }}>
                          Total:
                        </td>
                        <td style={{ textAlign: 'center', padding: '8px 10px', color: '#0369a1', fontFamily: 'monospace' }}>
                          {selectedSiteRow.total_taken}
                        </td>
                        <td style={{ textAlign: 'center', padding: '8px 10px', color: '#b45309', fontFamily: 'monospace' }}>
                          {selectedSiteRow.total_returned}
                        </td>
                        <td style={{ textAlign: 'center', padding: '8px 10px', color: '#047857', fontFamily: 'monospace', fontSize: '0.95rem' }}>
                          {selectedSiteRow.total_available}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            </div>

            <div className="um-modal-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setSelectedSiteRow(null)}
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
