'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import ToastNotification from '@/components/ToastNotification';
import TablePaginationBar from '@/components/TablePaginationBar';

export default function PaymentsPageView() {
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [notification, setNotification] = useState(null);
  const showToast = (message, type = 'success') => {
    setNotification({ type, message });
    setTimeout(() => {
      setNotification((curr) => (curr?.message === message ? null : curr));
    }, 4500);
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

  const fetchPayments = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/payments');
      const data = await res.json();
      if (data.success && Array.isArray(data.payments)) {
        setPayments(data.payments);
      } else {
        showToast(data.message || 'Failed to load payments.', 'error');
      }
    } catch (err) {
      console.error('Error fetching payments:', err);
      showToast('Network error while loading payments.', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPayments();
  }, [fetchPayments]);

  const filteredPayments = useMemo(() => {
    return payments.filter((item) => {
      if (categoryFilter !== 'ALL' && item.category !== categoryFilter) {
        return false;
      }
      if (!search.trim()) return true;
      const q = search.toLowerCase().trim();
      const pId = String(item.id || '').toLowerCase();
      const cat = (item.category || '').toLowerCase();
      const amt = String(item.amount || '').toLowerCase();
      const cName = (item.challan_customer_name || '').toLowerCase();
      const cNo = String(item.challan_id || '').toLowerCase();
      return (
        pId.includes(q) ||
        cat.includes(q) ||
        amt.includes(q) ||
        cName.includes(q) ||
        cNo.includes(q)
      );
    });
  }, [payments, search, categoryFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, categoryFilter, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredPayments.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedPayments = useMemo(() => {
    const start = (safeCurrentPage - 1) * pageSize;
    return filteredPayments.slice(start, start + pageSize);
  }, [filteredPayments, safeCurrentPage, pageSize]);

  return (
    <div className="ps-management-container">
      {/* Toast Notification */}
      <ToastNotification notification={notification} onClose={() => setNotification(null)} />

      <section className="ps-table-section">
        <div className="ps-section-top-block" style={{ gap: 10 }}>
          <div className="saas-page-header">
            <div className="saas-page-header-left">
              <div className="ps-title-row">
                <div className="ps-icon-badge" style={{ background: '#eff6ff', color: '#1d63eb' }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="1" y="4" width="22" height="16" rx="2" ry="2" />
                    <line x1="1" y1="10" x2="23" y2="10" />
                  </svg>
                </div>
                <h2 className="ps-section-title">
                  <span>Payments</span>
                  <span className="saas-count-pill">{payments.length}</span>
                </h2>
              </div>

              <p className="ps-instruction-text">
                Track customer payments received, challan advance receipts, and vendor payouts.
              </p>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <select
                className="um-form-input no-icon"
                style={{ width: 155, height: 36, fontSize: '0.84rem', padding: '0 10px', background: '#ffffff' }}
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter by Category"
              >
                <option value="ALL">All Categories</option>
                <option value="Received">Received</option>
                <option value="Send">Send</option>
              </select>
            </div>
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
                placeholder="Search Payments (ID, Category, Amount, Customer, Challan)..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button
                  type="button"
                  className="um-search-clear-btn"
                  onClick={() => setSearch('')}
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
              onClick={() => {
                setSearch('');
                setCategoryFilter('ALL');
              }}
              disabled={!search && categoryFilter === 'ALL'}
              title="Reset filters"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                <path d="M3 3v5h5" />
              </svg>
              <span>Reset</span>
            </button>
          </div>
        </div>

        <div className="ps-fixed-table-card">
          {loading ? (
            <div className="um-loading-state">
              <div className="spinner spinner-primary" style={{ width: 28, height: 28 }} />
              <span>Loading payments...</span>
            </div>
          ) : filteredPayments.length === 0 ? (
            <div className="um-empty-state">
              <div className="um-empty-icon-wrap">
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="1" y="4" width="22" height="16" rx="2" ry="2" />
                  <line x1="1" y1="10" x2="23" y2="10" />
                </svg>
              </div>
              <h3 className="um-empty-title">
                {search || categoryFilter !== 'ALL' ? 'No payments match your filter' : 'No payments recorded yet'}
              </h3>
              <p className="um-empty-desc">
                {search || categoryFilter !== 'ALL'
                  ? 'Try adjusting your search or category filter.'
                  : 'Payments will appear here when created through delivery challan advance payments.'}
              </p>
            </div>
          ) : (
            <>
              <div className="saas-desktop-table-wrap">
                <div className="ps-table-scroll-container">
                  <table className="um-table">
                    <thead>
                      <tr>
                        <th style={{ width: 120 }}>Payment ID</th>
                        <th style={{ width: 150 }}>Category</th>
                        <th style={{ textAlign: 'right', width: 160 }}>Amount</th>
                        <th>Linked Reference</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedPayments.map((p) => (
                        <tr key={p.id} className="ps-table-row">
                          <td>
                            <span className="challan-number-badge" style={{ color: '#475569', background: '#f8fafc', borderColor: '#e2e8f0' }}>
                              {p.id}
                            </span>
                          </td>

                          <td>
                            <span
                              className={`ps-tag ${p.category === 'Received' ? 'tag-registered' : 'tag-unregistered'}`}
                              style={{
                                background: p.category === 'Received' ? '#ecfdf5' : '#fff1f2',
                                color: p.category === 'Received' ? '#047857' : '#be123c',
                                borderColor: p.category === 'Received' ? '#a7f3d0' : '#fecdd3',
                              }}
                            >
                              {p.category}
                            </span>
                          </td>

                          <td style={{ textAlign: 'right' }}>
                            <span style={{ fontWeight: 700, fontFamily: 'monospace, var(--font-sans)', color: p.category === 'Received' ? '#047857' : '#be123c' }}>
                              {formatCurrency(p.amount)}
                            </span>
                          </td>

                          <td>
                            {p.challan_id ? (
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <span className="challan-number-badge" style={{ fontSize: '0.78rem', padding: '1px 6px' }}>
                                  Challan {p.challan_id}
                                </span>
                                <span style={{ fontSize: '0.84rem', color: '#64748b' }}>
                                  ({p.challan_customer_name})
                                </span>
                              </div>
                            ) : (
                              <span className="text-muted" style={{ fontSize: '0.84rem' }}>Direct Payment</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile Card List */}
              <div className="saas-mobile-cards-list">
                {paginatedPayments.map((p) => (
                  <div key={`mobile-payment-${p.id}`} className="saas-mobile-card">
                    <div className="saas-mobile-card-top">
                      <span className="saas-mobile-id-badge">Payment #{p.id}</span>
                      <span
                        className={`ps-tag ${p.category === 'Received' ? 'tag-registered' : 'tag-unregistered'}`}
                        style={{
                          background: p.category === 'Received' ? '#ecfdf5' : '#fff1f2',
                          color: p.category === 'Received' ? '#047857' : '#be123c',
                          borderColor: p.category === 'Received' ? '#a7f3d0' : '#fecdd3',
                          padding: '2px 9px',
                          borderRadius: 9999,
                        }}
                      >
                        {p.category}
                      </span>
                    </div>

                    <div className="saas-mobile-card-lines">
                      <div className="saas-mobile-card-line">
                        {p.challan_id ? (
                          <span>
                            <strong>Challan {p.challan_id}</strong> · {p.challan_customer_name}
                          </span>
                        ) : (
                          <span style={{ color: '#64748b' }}>Direct Payment</span>
                        )}
                      </div>

                      <div className="saas-mobile-card-footer">
                        <span style={{ fontSize: '0.76rem', color: '#64748b' }}>Amount</span>
                        <span
                          className="saas-mobile-amount"
                          style={{ color: p.category === 'Received' ? '#047857' : '#be123c' }}
                        >
                          {formatCurrency(p.amount)}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <TablePaginationBar
                totalItems={filteredPayments.length}
                currentPage={safeCurrentPage}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
                onPageSizeChange={setPageSize}
                itemLabel="payments"
              />
            </>
          )}
        </div>
      </section>
    </div>
  );
}
