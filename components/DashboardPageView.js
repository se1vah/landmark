'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import ToastNotification from '@/components/ToastNotification';
import { getCurrentIstDateYmd, parseDateTimeParts } from '@/lib/dateTime';

const formatNumber = (val) => {
  const num = Number(val);
  if (isNaN(num)) return '0';
  return new Intl.NumberFormat('en-IN').format(num);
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

const formatShortDate = (ymd) => {
  if (!ymd) return '—';
  const parts = parseDateTimeParts(ymd);
  if (!parts) return ymd;
  const utcRef = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  if (isNaN(utcRef.getTime())) return ymd;
  return utcRef.toLocaleDateString('en-IN', {
    timeZone: 'UTC',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

export default function DashboardPageView() {
  // Default Date Range: 1st of current IST month through Today
  const initialDates = useMemo(() => {
    const today = getCurrentIstDateYmd();
    const monthStart = `${today.slice(0, 7)}-01`;
    return { from: monthStart, to: today };
  }, []);

  // Draft inputs & applied range
  const [fromDateInput, setFromDateInput] = useState(initialDates.from);
  const [toDateInput, setToDateInput] = useState(initialDates.to);
  const [appliedRange, setAppliedRange] = useState(initialDates);
  const [dateError, setDateError] = useState('');

  // Top summary counts
  const [summaryCounts, setSummaryCounts] = useState({
    parties: 0,
    sites: 0,
    vendors: 0,
  });

  // Date-filtered metrics
  const [challansCount, setChallansCount] = useState(0);
  const [paymentsReceivedTotal, setPaymentsReceivedTotal] = useState(0);

  // Material stock overview raw data
  const [materials, setMaterials] = useState([]);
  const [stockRecords, setStockRecords] = useState([]);
  const [takenItems, setTakenItems] = useState([]);
  const [returnChallans, setReturnChallans] = useState([]);

  // Loading & Error states
  const [loadingBase, setLoadingBase] = useState(true);
  const [loadingRange, setLoadingRange] = useState(true);
  const [notification, setNotification] = useState(null);

  const showToast = useCallback((message, type = 'error') => {
    setNotification({ type, message });
    setTimeout(() => {
      setNotification((curr) => (curr?.message === message ? null : curr));
    }, 4500);
  }, []);

  // Fetch company-wide summary counts & stock overview inputs
  const fetchBaseData = useCallback(async () => {
    try {
      setLoadingBase(true);
      const [partiesRes, sitesRes, materialsRes, stockRes, takenRes, returnRes] = await Promise.all([
        fetch('/api/parties?type=all', { cache: 'no-store' }),
        fetch('/api/sites', { cache: 'no-store' }),
        fetch('/api/materials?sort=id_asc', { cache: 'no-store' }),
        fetch('/api/stock-information', { cache: 'no-store' }),
        fetch('/api/challan-items?challan_type=Taken', { cache: 'no-store' }),
        fetch('/api/challans?challan_type=Return&include_items=1', { cache: 'no-store' }),
      ]);

      const [partiesData, sitesData, materialsData, stockData, takenData, returnData] =
        await Promise.all([
          partiesRes.json(),
          sitesRes.json(),
          materialsRes.json(),
          stockRes.json(),
          takenRes.json(),
          returnRes.json(),
        ]);

      const allParties =
        partiesData.success && Array.isArray(partiesData.parties) ? partiesData.parties : [];
      const partiesOnlyCount = allParties.filter((p) => p.type !== 'Vendor').length;
      const vendorsOnlyCount = allParties.filter((p) => p.type === 'Vendor').length;
      const sitesCount =
        sitesData.success && Array.isArray(sitesData.sites) ? sitesData.sites.length : 0;

      setSummaryCounts({
        parties: partiesOnlyCount,
        sites: sitesCount,
        vendors: vendorsOnlyCount,
      });

      if (materialsData.success && Array.isArray(materialsData.materials)) {
        setMaterials(materialsData.materials);
      }
      if (stockData.success && Array.isArray(stockData.records)) {
        setStockRecords(stockData.records);
      }
      if (takenData.success && Array.isArray(takenData.items)) {
        setTakenItems(takenData.items);
      }
      if (returnData.success && Array.isArray(returnData.challans)) {
        setReturnChallans(returnData.challans);
      }

      if (
        !partiesData.success ||
        !sitesData.success ||
        !materialsData.success ||
        !stockData.success ||
        !takenData.success ||
        !returnData.success
      ) {
        showToast('Some dashboard summary or stock data failed to load completely.', 'error');
      }
    } catch (err) {
      console.error('Dashboard base fetch error:', err);
      showToast('Network error while loading dashboard data.', 'error');
    } finally {
      setLoadingBase(false);
    }
  }, [showToast]);

  // Fetch date-filtered Challans Count & Payments Received Total
  const fetchDateRangeData = useCallback(
    async (from, to) => {
      try {
        setLoadingRange(true);
        const challanQs = new URLSearchParams({ from_date: from, to_date: to });
        const paymentQs = new URLSearchParams({
          category: 'Received',
          from_date: from,
          to_date: to,
        });

        const [challanRes, paymentRes] = await Promise.all([
          fetch(`/api/challans?${challanQs.toString()}`, { cache: 'no-store' }),
          fetch(`/api/payments?${paymentQs.toString()}`, { cache: 'no-store' }),
        ]);

        const [challanData, paymentData] = await Promise.all([
          challanRes.json(),
          paymentRes.json(),
        ]);

        if (challanData.success && Array.isArray(challanData.challans)) {
          setChallansCount(challanData.challans.length);
        } else {
          setChallansCount(0);
        }

        if (paymentData.success && Array.isArray(paymentData.payments)) {
          const totalReceived = paymentData.payments.reduce(
            (sum, p) => sum + (parseFloat(p.amount) || 0),
            0
          );
          setPaymentsReceivedTotal(totalReceived);
        } else {
          setPaymentsReceivedTotal(0);
        }

        if (!challanData.success || !paymentData.success) {
          showToast('Failed to fetch date-filtered challan or payment totals.', 'error');
        }
      } catch (err) {
        console.error('Dashboard date-range fetch error:', err);
        showToast('Network error while loading date-filtered metrics.', 'error');
      } finally {
        setLoadingRange(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    fetchBaseData();
    fetchDateRangeData(initialDates.from, initialDates.to);
  }, [fetchBaseData, fetchDateRangeData, initialDates.from, initialDates.to]);

  const handleApplyDateFilter = (e) => {
    e.preventDefault();
    if (!fromDateInput || !toDateInput) {
      const msg = 'Please select both From Date and To Date.';
      setDateError(msg);
      showToast(msg, 'error');
      return;
    }
    if (fromDateInput > toDateInput) {
      const msg = 'From Date cannot be later than To Date.';
      setDateError(msg);
      showToast(msg, 'error');
      return;
    }

    setDateError('');
    setAppliedRange({ from: fromDateInput, to: toDateInput });
    fetchDateRangeData(fromDateInput, toDateInput);
  };

  // Compute Purchased, Issued (Taken - Returned), and Available for every company material
  const materialStockCards = useMemo(() => {
    const purchasedByMatId = new Map();
    stockRecords.forEach((rec) => {
      const qMap = rec.quantitiesByMaterialId || {};
      Object.entries(qMap).forEach(([matIdStr, qty]) => {
        const matId = Number(matIdStr);
        if (matId) {
          purchasedByMatId.set(matId, (purchasedByMatId.get(matId) || 0) + (Number(qty) || 0));
        }
      });
    });

    const takenByMatId = new Map();
    takenItems.forEach((it) => {
      const matId = Number(it.material_id);
      if (matId) {
        takenByMatId.set(matId, (takenByMatId.get(matId) || 0) + (Number(it.qty) || 0));
      }
    });

    const returnedByMatId = new Map();
    returnChallans.forEach((ch) => {
      const items = Array.isArray(ch.items) ? ch.items : [];
      items.forEach((it) => {
        const matId = Number(it.material_id);
        if (matId) {
          returnedByMatId.set(matId, (returnedByMatId.get(matId) || 0) + (Number(it.qty) || 0));
        }
      });
    });

    return materials.map((mat) => {
      const matId = Number(mat.id);
      const purchased = purchasedByMatId.get(matId) || 0;
      const totalTaken = takenByMatId.get(matId) || 0;
      const totalReturned = returnedByMatId.get(matId) || 0;
      const issued = totalTaken - totalReturned;
      const available = purchased - issued;
      const unit = (mat.unit || mat.material_unit || '').trim() || 'Nos';

      return {
        id: matId,
        material_name: mat.material_name,
        unit,
        purchased,
        issued,
        available,
      };
    });
  }, [materials, stockRecords, takenItems, returnChallans]);

  const formattedDateRangeLabel = `${formatShortDate(appliedRange.from)} – ${formatShortDate(appliedRange.to)}`;

  return (
    <div className="dash-page">
      <ToastNotification notification={notification} onClose={() => setNotification(null)} />

      {/* 1. TOP SUMMARY CARDS: PARTIES | SITES | VENDORS */}
      <section aria-label="Company Summary Metrics">
        <div className="dash-grid-3">
          {/* Card 1: Parties */}
          <div className="dash-stat-card" id="dashboard-card-parties">
            <div className="dash-stat-meta">
              <span className="dash-stat-label">Parties</span>
              <span className="dash-stat-value">
                {loadingBase ? '—' : formatNumber(summaryCounts.parties)}
              </span>
              <span className="dash-stat-sub">Total registered client parties</span>
            </div>
            <div className="dash-stat-icon" style={{ background: '#eff6ff', color: '#2563eb' }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
            </div>
          </div>

          {/* Card 2: Sites */}
          <div className="dash-stat-card" id="dashboard-card-sites">
            <div className="dash-stat-meta">
              <span className="dash-stat-label">Sites</span>
              <span className="dash-stat-value">
                {loadingBase ? '—' : formatNumber(summaryCounts.sites)}
              </span>
              <span className="dash-stat-sub">Total project sites</span>
            </div>
            <div className="dash-stat-icon" style={{ background: '#ecfdf5', color: '#059669' }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                <circle cx="12" cy="10" r="3" />
              </svg>
            </div>
          </div>

          {/* Card 3: Vendors */}
          <div className="dash-stat-card" id="dashboard-card-vendors">
            <div className="dash-stat-meta">
              <span className="dash-stat-label">Vendors</span>
              <span className="dash-stat-value">
                {loadingBase ? '—' : formatNumber(summaryCounts.vendors)}
              </span>
              <span className="dash-stat-sub">Total supplier vendors</span>
            </div>
            <div className="dash-stat-icon" style={{ background: '#f5f3ff', color: '#7c3aed' }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 9l1-5h16l1 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9z" />
                <line x1="3" y1="9" x2="21" y2="9" />
                <path d="M9 22V12h6v10" />
              </svg>
            </div>
          </div>
        </div>
      </section>

      {/* 2. DATE RANGE FILTER BAR */}
      <section aria-label="Date Range Filter">
        <form className="dash-filter-bar" onSubmit={handleApplyDateFilter} noValidate>
          <div className="dash-filter-fields">
            <div className="dash-date-group">
              <label className="dash-date-label" htmlFor="dashboard-from-date">
                From Date
              </label>
              <input
                id="dashboard-from-date"
                type="date"
                className="dash-date-input"
                value={fromDateInput}
                onChange={(e) => {
                  setFromDateInput(e.target.value);
                  if (dateError) setDateError('');
                }}
              />
            </div>

            <div className="dash-date-group">
              <label className="dash-date-label" htmlFor="dashboard-to-date">
                To Date
              </label>
              <input
                id="dashboard-to-date"
                type="date"
                className="dash-date-input"
                value={toDateInput}
                onChange={(e) => {
                  setToDateInput(e.target.value);
                  if (dateError) setDateError('');
                }}
              />
            </div>

            <button
              type="submit"
              id="dashboard-apply-date-btn"
              className="dash-apply-btn"
              disabled={loadingRange}
            >
              {loadingRange ? (
                <>
                  <span className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} />
                  <span>Applying...</span>
                </>
              ) : (
                <span>Apply</span>
              )}
            </button>
          </div>

          {dateError ? (
            <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#dc2626' }}>
              {dateError}
            </span>
          ) : (
            <span style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 500 }}>
              Showing metrics for <strong style={{ color: '#334155' }}>{formattedDateRangeLabel}</strong>
            </span>
          )}
        </form>
      </section>

      {/* 3. DATE-FILTERED METRICS: CHALLANS COUNT | PAYMENTS RECEIVED */}
      <section aria-label="Challans and Payments Summary">
        <div className="dash-grid-2">
          {/* Challans Count Card */}
          <div className="dash-stat-card" id="dashboard-card-challans">
            <div className="dash-stat-meta">
              <span className="dash-stat-label">Challans</span>
              <span className="dash-stat-value">
                {loadingRange ? '—' : formatNumber(challansCount)}
              </span>
              <span className="dash-stat-sub">
                <span>Period:</span>
                <strong style={{ color: '#334155' }}>{formattedDateRangeLabel}</strong>
              </span>
            </div>
            <div className="dash-stat-icon" style={{ background: '#fffbeb', color: '#d97706' }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
                <rect x="8" y="2" width="8" height="4" rx="1" ry="1" />
                <path d="M9 14l2 2 4-4" />
              </svg>
            </div>
          </div>

          {/* Payments Received Card */}
          <div className="dash-stat-card" id="dashboard-card-payments">
            <div className="dash-stat-meta">
              <span className="dash-stat-label">Payments Received</span>
              <span className="dash-stat-value" style={{ color: '#047857' }}>
                {loadingRange ? '—' : formatCurrency(paymentsReceivedTotal)}
              </span>
              <span className="dash-stat-sub">
                <span>Period:</span>
                <strong style={{ color: '#334155' }}>{formattedDateRangeLabel}</strong>
              </span>
            </div>
            <div className="dash-stat-icon" style={{ background: '#ecfdf5', color: '#047857' }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M6 3h12" />
                <path d="M6 8h12" />
                <path d="m6 13 8.5 8" />
                <path d="M6 13h3" />
                <path d="M9 13c6.667 0 6.667-10 0-10" />
              </svg>
            </div>
          </div>
        </div>
      </section>

      {/* 4. MATERIAL STOCK OVERVIEW */}
      <section aria-labelledby="material-stock-overview-heading">
        <div className="dash-section-header">
          <div className="dash-section-title-wrap">
            <div
              className="ps-icon-badge"
              style={{ background: '#eff6ff', color: '#2563eb' }}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
                <path d="m3.3 7 8.7 5 8.7-5" />
                <path d="M12 22V12" />
              </svg>
            </div>
            <h2 id="material-stock-overview-heading" className="dash-section-title">
              Material Stock Overview
            </h2>
          </div>

          <span
            style={{
              fontSize: '0.78rem',
              fontWeight: 600,
              color: '#475569',
              background: '#f1f5f9',
              padding: '4px 10px',
              borderRadius: 999,
            }}
          >
            {loadingBase ? 'Loading...' : `${materialStockCards.length} Material${materialStockCards.length === 1 ? '' : 's'}`}
          </span>
        </div>

        {loadingBase ? (
          <div
            className="dash-stat-card"
            style={{ justifyContent: 'center', minHeight: 160 }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: '#64748b', fontWeight: 500 }}>
              <div className="spinner spinner-primary" style={{ width: 22, height: 22 }} />
              <span>Loading material stock overview...</span>
            </div>
          </div>
        ) : materialStockCards.length === 0 ? (
          <div
            className="dash-stat-card"
            style={{ justifyContent: 'center', minHeight: 160, textAlign: 'center' }}
          >
            <div style={{ color: '#64748b', fontSize: '0.9rem' }}>
              No materials found for your company. Add materials to view live stock balances.
            </div>
          </div>
        ) : (
          <div className="dash-materials-grid">
            {materialStockCards.map((mat) => (
              <div key={mat.id} className="dash-material-card" id={`dashboard-material-card-${mat.id}`}>
                <div className="dash-material-head">
                  <div className="dash-material-icon" aria-hidden="true">
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
                      <path d="m3.3 7 8.7 5 8.7-5" />
                      <path d="M12 22V12" />
                    </svg>
                  </div>
                  <h3 className="dash-material-name">{mat.material_name}</h3>
                </div>

                <div className="dash-material-metrics">
                  <div className="dash-metric-row">
                    <span className="dash-metric-label">Purchased</span>
                    <span className="dash-metric-val" style={{ color: '#1d4ed8' }}>
                      {formatNumber(mat.purchased)} {mat.unit}
                    </span>
                  </div>

                  <div className="dash-metric-row">
                    <span className="dash-metric-label">Issued</span>
                    <span className="dash-metric-val" style={{ color: '#b45309' }}>
                      {formatNumber(mat.issued)} {mat.unit}
                    </span>
                  </div>

                  <div
                    className="dash-metric-row"
                    style={{
                      background:
                        mat.available > 0
                          ? '#ecfdf5'
                          : mat.available < 0
                            ? '#fff1f2'
                            : '#f8fafc',
                    }}
                  >
                    <span
                      className="dash-metric-label"
                      style={{
                        color:
                          mat.available > 0
                            ? '#065f46'
                            : mat.available < 0
                              ? '#9f1239'
                              : '#475569',
                      }}
                    >
                      Available
                    </span>
                    <span
                      className="dash-metric-val"
                      style={{
                        color:
                          mat.available > 0
                            ? '#047857'
                            : mat.available < 0
                              ? '#dc2626'
                              : '#475569',
                      }}
                    >
                      {formatNumber(mat.available)} {mat.unit}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
