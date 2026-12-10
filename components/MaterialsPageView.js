'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import ToastNotification from '@/components/ToastNotification';
import { usePermissions } from '@/components/PermissionContext';
import TablePaginationBar from '@/components/TablePaginationBar';

export default function MaterialsPageView() {
  const { canCreate, canEdit, canDelete } = usePermissions();
  // ==========================================
  // STATE: MATERIALS
  // ==========================================
  const [materials, setMaterials] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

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
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [activeMaterial, setActiveMaterial] = useState(null);

  const [materialNameInput, setMaterialNameInput] = useState('');
  const [perDayRateInput, setPerDayRateInput] = useState('0.00');
  const [perMonthRateInput, setPerMonthRateInput] = useState('0.00');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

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

  // ==========================================
  // DATA FETCHING: MATERIALS
  // ==========================================
  const fetchMaterials = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/materials?sort=name_asc');
      const data = await res.json();
      if (data.success && Array.isArray(data.materials)) {
        setMaterials(data.materials);
      } else {
        showToast(data.message || 'Failed to load materials.', 'error');
      }
    } catch (err) {
      console.error('Failed to fetch materials:', err);
      showToast('Network error while loading materials.', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMaterials();
  }, [fetchMaterials]);

  // ==========================================
  // FILTERED LIST (Alphabetical ascending order by Material Name)
  // ==========================================
  const filteredMaterials = useMemo(() => {
    let list = materials;
    if (search.trim()) {
      const q = search.toLowerCase().trim();
      list = materials.filter((m) =>
        (m.material_name || '').toLowerCase().includes(q)
      );
    }
    return [...list].sort((a, b) =>
      (a.material_name || '').localeCompare(b.material_name || '', undefined, { sensitivity: 'base' })
    );
  }, [materials, search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredMaterials.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedMaterials = useMemo(() => {
    const start = (safeCurrentPage - 1) * pageSize;
    return filteredMaterials.slice(start, start + pageSize);
  }, [filteredMaterials, safeCurrentPage, pageSize]);

  // ==========================================
  // ACTIONS: CREATE
  // ==========================================
  const handleOpenCreate = () => {
    if (!canCreate) return;
    setMaterialNameInput('');
    setPerDayRateInput('0.00');
    setPerMonthRateInput('0.00');
    setFormError('');
    setIsCreateOpen(true);
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    const cleanName = materialNameInput.trim();

    if (!cleanName) {
      setFormError('Material Name is required.');
      return;
    }

    if (cleanName.length > 150) {
      setFormError('Material Name cannot exceed 150 characters.');
      return;
    }

    const cleanDayRate = perDayRateInput === '' ? 0 : Number(perDayRateInput);
    if (isNaN(cleanDayRate) || cleanDayRate < 0) {
      setFormError('Per Day Rate must be a valid non-negative number.');
      return;
    }

    const cleanMonthRate = perMonthRateInput === '' ? 0 : Number(perMonthRateInput);
    if (isNaN(cleanMonthRate) || cleanMonthRate < 0) {
      setFormError('Per Month Rate must be a valid non-negative number.');
      return;
    }

    setSubmitting(true);
    setFormError('');

    try {
      const res = await fetch('/api/materials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          material_name: cleanName,
          per_day_rate: cleanDayRate,
          per_month_rate: cleanMonthRate,
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        setFormError(data.message || 'Failed to create material.');
        showToast(data.message || 'Failed to create material.', 'error');
        return;
      }

      setIsCreateOpen(false);
      setMaterialNameInput('');
      setPerDayRateInput('0.00');
      setPerMonthRateInput('0.00');
      showToast(data.message || 'Material created successfully.', 'success');
      await fetchMaterials();
    } catch (err) {
      console.error('Error creating material:', err);
      setFormError('A network error occurred. Please try again.');
      showToast('Network error while creating material.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // ==========================================
  // ACTIONS: EDIT
  // ==========================================
  const handleOpenEdit = (material) => {
    if (!canEdit) return;
    setActiveMaterial(material);
    setMaterialNameInput(material.material_name || '');
    setPerDayRateInput(
      material.per_day_rate !== null && material.per_day_rate !== undefined
        ? Number(material.per_day_rate).toFixed(2)
        : '0.00'
    );
    setPerMonthRateInput(
      material.per_month_rate !== null && material.per_month_rate !== undefined
        ? Number(material.per_month_rate).toFixed(2)
        : '0.00'
    );
    setFormError('');
    setIsEditOpen(true);
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!activeMaterial) return;

    const cleanName = materialNameInput.trim();

    if (!cleanName) {
      setFormError('Material Name is required.');
      return;
    }

    if (cleanName.length > 150) {
      setFormError('Material Name cannot exceed 150 characters.');
      return;
    }

    const cleanDayRate = perDayRateInput === '' ? 0 : Number(perDayRateInput);
    if (isNaN(cleanDayRate) || cleanDayRate < 0) {
      setFormError('Per Day Rate must be a valid non-negative number.');
      return;
    }

    const cleanMonthRate = perMonthRateInput === '' ? 0 : Number(perMonthRateInput);
    if (isNaN(cleanMonthRate) || cleanMonthRate < 0) {
      setFormError('Per Month Rate must be a valid non-negative number.');
      return;
    }

    setSubmitting(true);
    setFormError('');

    try {
      const res = await fetch(`/api/materials/${activeMaterial.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          material_name: cleanName,
          per_day_rate: cleanDayRate,
          per_month_rate: cleanMonthRate,
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        setFormError(data.message || 'Failed to update material.');
        showToast(data.message || 'Failed to update material.', 'error');
        return;
      }

      setIsEditOpen(false);
      showToast(data.message || 'Material updated successfully.', 'success');
      await fetchMaterials();
    } catch (err) {
      console.error('Error updating material:', err);
      setFormError('A network error occurred. Please try again.');
      showToast('Network error while updating material.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // ==========================================
  // ACTIONS: DELETE
  // ==========================================
  const handleOpenDelete = (material) => {
    if (!canDelete) return;
    setActiveMaterial(material);
    setIsDeleteOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!activeMaterial) return;

    setSubmitting(true);
    try {
      const res = await fetch(`/api/materials/${activeMaterial.id}`, {
        method: 'DELETE',
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        showToast(data.message || 'Failed to delete material.', 'error');
        return;
      }

      setIsDeleteOpen(false);
      setActiveMaterial(null);
      showToast(data.message || 'Material deleted successfully.', 'success');
      await fetchMaterials();
    } catch (err) {
      console.error('Error deleting material:', err);
      showToast('Network error while deleting material.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="ps-management-container">
      {/* Toast Notification */}
      <ToastNotification notification={notification} onClose={() => setNotification(null)} />

      {/* MATERIALS SECTION */}
      <section className="ps-table-section ps-single-table-section" aria-labelledby="materials-heading">
        <div className="ps-section-top-block" style={{ gap: 10 }}>
          <div className="saas-page-header">
            <div className="saas-page-header-left">
              <div className="ps-title-row">
                <div className="ps-icon-badge badge-materials">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
                  </svg>
                </div>
                <h2 id="materials-heading" className="ps-section-title">
                  <span>Materials</span>
                  <span className="saas-count-pill">{materials.length}</span>
                </h2>
              </div>

              <p className="ps-instruction-text">
                Manage centering materials, equipment, and structural items.
              </p>
            </div>

            {canCreate && (
              <button
                type="button"
                className="btn-primary ps-action-btn"
                onClick={handleOpenCreate}
                id="create-material-btn"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                <span>Create Material</span>
              </button>
            )}
          </div>

          {/* Search + Reset */}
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
                placeholder="Search Materials (Name)..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search Materials"
                id="materials-search-input"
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

        {/* Materials Table Card */}
        <div className="ps-fixed-table-card">
          {loading ? (
            <div className="um-loading-state">
              <div className="spinner spinner-primary" style={{ width: 28, height: 28 }} />
              <span>Loading materials...</span>
            </div>
          ) : filteredMaterials.length === 0 ? (
            <div className="um-empty-state">
              <div className="um-empty-icon-wrap" style={{ background: '#ecfeff', color: '#0891b2' }}>
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
                </svg>
              </div>
              <h3 className="um-empty-title">
                {search ? 'No materials match your search' : 'No materials created yet'}
              </h3>
              <p className="um-empty-desc">
                {search
                  ? `No material records matching "${search}". Try a different keyword.`
                  : 'Start by creating your first material using the "Create Material" button above.'}
              </p>
              {!search && canCreate && (
                <button type="button" className="btn-primary" onClick={handleOpenCreate}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                  <span>Create Your First Material</span>
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="saas-desktop-table-wrap">
                <div className="ps-table-scroll-container">
                  <table className="um-table" id="materials-data-table">
                    <thead>
                      <tr>
                        <th>Material Name</th>
                        <th style={{ textAlign: 'right' }}>Per Day Rate (₹)</th>
                        <th style={{ textAlign: 'right' }}>Per Month Rate (₹)</th>
                        <th style={{ textAlign: 'right', minWidth: 100 }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedMaterials.map((material) => (
                        <tr
                          key={material.id}
                          className="ps-table-row"
                          id={`material-row-${material.id}`}
                        >
                          <td>
                            <div className="ps-name-cell">
                              <span className="ps-party-name" style={{ fontSize: '0.88rem', fontWeight: 600 }}>
                                {material.material_name}
                              </span>
                            </div>
                          </td>

                          <td style={{ textAlign: 'right' }}>
                            <span className="ps-balance-text">
                              {formatCurrency(material.per_day_rate)}
                            </span>
                          </td>

                          <td style={{ textAlign: 'right' }}>
                            <span className="ps-balance-text">
                              {formatCurrency(material.per_month_rate)}
                            </span>
                          </td>

                          <td style={{ textAlign: 'right' }}>
                            <div className="um-actions-cell" style={{ justifyContent: 'flex-end' }}>
                              {canEdit && (
                                <button
                                  type="button"
                                  className="um-action-btn edit-btn"
                                  title={`Edit ${material.material_name}`}
                                  onClick={() => handleOpenEdit(material)}
                                  id={`edit-material-${material.id}`}
                                  aria-label={`Edit ${material.material_name}`}
                                >
                                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                                  </svg>
                                </button>
                              )}

                              {canDelete && (
                                <button
                                  type="button"
                                  className="um-action-btn delete-btn"
                                  title={`Delete ${material.material_name}`}
                                  onClick={() => handleOpenDelete(material)}
                                  id={`delete-material-${material.id}`}
                                  aria-label={`Delete ${material.material_name}`}
                                >
                                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M3 6h18" />
                                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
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
                {paginatedMaterials.map((material) => (
                  <div key={`mobile-material-${material.id}`} className="saas-mobile-card">
                    <div className="saas-mobile-card-top">
                      <span className="saas-mobile-id-badge">{material.material_name}</span>

                      <div className="saas-mobile-card-actions">
                        {canEdit && (
                          <button
                            type="button"
                            className="um-action-btn edit-btn"
                            title={`Edit ${material.material_name}`}
                            onClick={() => handleOpenEdit(material)}
                          >
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                              <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                            </svg>
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            className="um-action-btn delete-btn"
                            title={`Delete ${material.material_name}`}
                            onClick={() => handleOpenDelete(material)}
                          >
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M3 6h18" />
                              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                            </svg>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="saas-mobile-card-footer">
                      <span style={{ fontSize: '0.8rem', color: '#475569' }}>
                        Per Day: <strong>{formatCurrency(material.per_day_rate)}</strong>
                      </span>
                      <span className="saas-mobile-amount">
                        {formatCurrency(material.per_month_rate)} / mo
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <TablePaginationBar
                totalItems={filteredMaterials.length}
                currentPage={safeCurrentPage}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
                onPageSizeChange={setPageSize}
                itemLabel="materials"
              />
            </>
          )}
        </div>
      </section>

      {/* ========================================================================= */}
      {/* MODAL 1: CREATE MATERIAL                                                  */}
      {/* ========================================================================= */}
      {isCreateOpen && (
        <div className="um-modal-backdrop" onClick={() => !submitting && setIsCreateOpen(false)}>
          <div
            className="um-modal-dialog"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-material-title"
          >
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon" style={{ background: '#ecfeff', color: '#0891b2' }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
                  </svg>
                </div>
                <div>
                  <h3 id="create-material-title" className="um-modal-title">Create New Material</h3>
                  <p className="um-modal-subtitle">Add a new material to your company catalog</p>
                </div>
              </div>
              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => !submitting && setIsCreateOpen(false)}
                disabled={submitting}
                aria-label="Close dialog"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleCreateSubmit}>
              <div className="um-modal-body">
                {formError && (
                  <div className="um-form-alert error">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="8" x2="12" y2="12" />
                      <line x1="12" y1="16" x2="12.01" y2="16" />
                    </svg>
                    <span>{formError}</span>
                  </div>
                )}

                <div className="um-form-group">
                  <label className="um-form-label" htmlFor="create-material-name">
                    Material Name <span className="um-required">*</span>
                  </label>
                  <input
                    id="create-material-name"
                    type="text"
                    maxLength={150}
                    className={`um-form-input no-icon ${formError && !materialNameInput.trim() ? 'input-error' : ''}`}
                    placeholder="e.g., Centering Sheets 3x2"
                    value={materialNameInput}
                    onChange={(e) => {
                      setMaterialNameInput(e.target.value);
                      if (formError) setFormError('');
                    }}
                    autoFocus
                    required
                  />
                </div>

                <div className="um-form-grid-2" style={{ marginTop: '16px' }}>
                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="create-per-day-rate">
                      Per Day Rate (₹)
                    </label>
                    <input
                      id="create-per-day-rate"
                      type="number"
                      step="0.01"
                      min="0"
                      className="um-form-input no-icon"
                      placeholder="0.00"
                      value={perDayRateInput}
                      onFocus={(e) => {
                        if (e.target.value === '0.00' || e.target.value === '0') {
                          e.target.select();
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === '-' || e.key === 'e' || e.key === 'E' || e.key === '+') {
                          e.preventDefault();
                        }
                      }}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '' || (!isNaN(Number(val)) && Number(val) >= 0)) {
                          setPerDayRateInput(val);
                          if (formError) setFormError('');
                        }
                      }}
                    />
                  </div>

                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="create-per-month-rate">
                      Per Month Rate (₹)
                    </label>
                    <input
                      id="create-per-month-rate"
                      type="number"
                      step="0.01"
                      min="0"
                      className="um-form-input no-icon"
                      placeholder="0.00"
                      value={perMonthRateInput}
                      onFocus={(e) => {
                        if (e.target.value === '0.00' || e.target.value === '0') {
                          e.target.select();
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === '-' || e.key === 'e' || e.key === 'E' || e.key === '+') {
                          e.preventDefault();
                        }
                      }}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '' || (!isNaN(Number(val)) && Number(val) >= 0)) {
                          setPerMonthRateInput(val);
                          if (formError) setFormError('');
                        }
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className="um-modal-footer">
                <button
                  type="button"
                  className="btn-modal-cancel"
                  onClick={() => setIsCreateOpen(false)}
                  disabled={submitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-modal-submit"
                  disabled={submitting}
                  id="submit-create-material-btn"
                >
                  {submitting ? (
                    <>
                      <div className="spinner spinner-white" style={{ width: 14, height: 14 }} />
                      <span>Creating...</span>
                    </>
                  ) : (
                    <span>Create</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: EDIT MATERIAL                                                    */}
      {/* ========================================================================= */}
      {isEditOpen && activeMaterial && (
        <div className="um-modal-backdrop" onClick={() => !submitting && setIsEditOpen(false)}>
          <div
            className="um-modal-dialog"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-material-title"
          >
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon" style={{ background: '#ecfeff', color: '#0891b2' }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                  </svg>
                </div>
                <div>
                  <h3 id="edit-material-title" className="um-modal-title">Edit Material</h3>
                  <p className="um-modal-subtitle">Modify the material details and rates</p>
                </div>
              </div>
              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => !submitting && setIsEditOpen(false)}
                disabled={submitting}
                aria-label="Close dialog"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleEditSubmit}>
              <div className="um-modal-body">
                {formError && (
                  <div className="um-form-alert error">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="8" x2="12" y2="12" />
                      <line x1="12" y1="16" x2="12.01" y2="16" />
                    </svg>
                    <span>{formError}</span>
                  </div>
                )}

                <div className="um-form-group">
                  <label className="um-form-label" htmlFor="edit-material-name">
                    Material Name <span className="um-required">*</span>
                  </label>
                  <input
                    id="edit-material-name"
                    type="text"
                    maxLength={150}
                    className={`um-form-input no-icon ${formError && !materialNameInput.trim() ? 'input-error' : ''}`}
                    value={materialNameInput}
                    onChange={(e) => {
                      setMaterialNameInput(e.target.value);
                      if (formError) setFormError('');
                    }}
                    autoFocus
                    required
                  />
                </div>

                <div className="um-form-grid-2" style={{ marginTop: '16px' }}>
                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="edit-per-day-rate">
                      Per Day Rate (₹)
                    </label>
                    <input
                      id="edit-per-day-rate"
                      type="number"
                      step="0.01"
                      min="0"
                      className="um-form-input no-icon"
                      placeholder="0.00"
                      value={perDayRateInput}
                      onFocus={(e) => {
                        if (e.target.value === '0.00' || e.target.value === '0') {
                          e.target.select();
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === '-' || e.key === 'e' || e.key === 'E' || e.key === '+') {
                          e.preventDefault();
                        }
                      }}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '' || (!isNaN(Number(val)) && Number(val) >= 0)) {
                          setPerDayRateInput(val);
                          if (formError) setFormError('');
                        }
                      }}
                    />
                  </div>

                  <div className="um-form-group">
                    <label className="um-form-label" htmlFor="edit-per-month-rate">
                      Per Month Rate (₹)
                    </label>
                    <input
                      id="edit-per-month-rate"
                      type="number"
                      step="0.01"
                      min="0"
                      className="um-form-input no-icon"
                      placeholder="0.00"
                      value={perMonthRateInput}
                      onFocus={(e) => {
                        if (e.target.value === '0.00' || e.target.value === '0') {
                          e.target.select();
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === '-' || e.key === 'e' || e.key === 'E' || e.key === '+') {
                          e.preventDefault();
                        }
                      }}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '' || (!isNaN(Number(val)) && Number(val) >= 0)) {
                          setPerMonthRateInput(val);
                          if (formError) setFormError('');
                        }
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className="um-modal-footer">
                <button
                  type="button"
                  className="btn-modal-cancel"
                  onClick={() => setIsEditOpen(false)}
                  disabled={submitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-modal-submit"
                  disabled={submitting}
                  id="submit-edit-material-btn"
                >
                  {submitting ? (
                    <>
                      <div className="spinner spinner-white" style={{ width: 14, height: 14 }} />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>Save</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: DELETE CONFIRMATION                                              */}
      {/* ========================================================================= */}
      {isDeleteOpen && activeMaterial && (
        <div className="um-modal-backdrop" onClick={() => !submitting && setIsDeleteOpen(false)}>
          <div
            className="um-modal-dialog modal-danger"
            onClick={(e) => e.stopPropagation()}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-material-title"
          >
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon icon-danger">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                    <line x1="12" y1="9" x2="12" y2="13" />
                    <line x1="12" y1="17" x2="12.01" y2="17" />
                  </svg>
                </div>
                <div>
                  <h3 id="delete-material-title" className="um-modal-title">Delete Material?</h3>
                  <p className="um-modal-subtitle">Permanent action cannot be undone</p>
                </div>
              </div>
              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => !submitting && setIsDeleteOpen(false)}
                disabled={submitting}
                aria-label="Close dialog"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <div className="um-modal-body">
              <p style={{ color: 'var(--slate-700)', fontSize: '0.94rem', lineHeight: 1.6 }}>
                Are you sure you want to delete material{' '}
                <strong style={{ color: 'var(--slate-900)' }}>{activeMaterial.material_name}</strong>?
              </p>
            </div>

            <div className="um-modal-footer">
              <button
                type="button"
                className="btn-modal-cancel"
                onClick={() => setIsDeleteOpen(false)}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-modal-delete btn-modal-danger"
                onClick={handleDeleteConfirm}
                disabled={submitting}
                id="confirm-delete-material-btn"
              >
                {submitting ? (
                  <>
                    <div className="spinner spinner-white" style={{ width: 14, height: 14 }} />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <span>Delete Material</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
