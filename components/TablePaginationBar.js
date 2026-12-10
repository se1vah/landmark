'use client';

/**
 * Reusable modern SaaS pagination bar matching desktop & mobile reference views.
 * Shows entry range ("Showing 1 to 10 of 129 entries"), Rows per page dropdown,
 * and numbered page buttons with first/prev/next/last controls.
 */
export default function TablePaginationBar({
  totalItems = 0,
  currentPage = 1,
  pageSize = 25,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 25, 50, 100],
  itemLabel = 'entries',
}) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startEntry = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endEntry = Math.min(safePage * pageSize, totalItems);

  // Build compact page list with ellipsis (e.g., [1, 2, 3, '...', 13])
  const getPageNumbers = () => {
    if (totalPages <= 6) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }

    const pages = [];
    if (safePage <= 3) {
      pages.push(1, 2, 3, 4, '...', totalPages);
    } else if (safePage >= totalPages - 2) {
      pages.push(1, '...', totalPages - 3, totalPages - 2, totalPages - 1, totalPages);
    } else {
      pages.push(1, '...', safePage - 1, safePage, safePage + 1, '...', totalPages);
    }
    return pages;
  };

  const pageNumbers = getPageNumbers();

  return (
    <div className="saas-pagination-bar">
      <div className="saas-pagination-summary">
        <span className="saas-pagination-summary-desktop">
          Showing <strong>{startEntry}</strong> to <strong>{endEntry}</strong> of{' '}
          <strong>{totalItems}</strong> {itemLabel}
        </span>
        <span className="saas-pagination-summary-mobile">
          <strong>{startEntry}–{endEntry}</strong> of <strong>{totalItems}</strong>
        </span>
      </div>

      <div className="saas-pagination-controls-wrap">
        {typeof onPageSizeChange === 'function' && (
          <label className="saas-rows-select-wrap">
            <span>Rows per page</span>
            <select
              className="saas-rows-select"
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              aria-label="Rows per page"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="saas-page-buttons" role="navigation" aria-label="Pagination">
          <button
            type="button"
            className="saas-page-btn"
            onClick={() => onPageChange(1)}
            disabled={safePage <= 1}
            title="First page"
            aria-label="First page"
          >
            «
          </button>
          <button
            type="button"
            className="saas-page-btn"
            onClick={() => onPageChange(Math.max(1, safePage - 1))}
            disabled={safePage <= 1}
            title="Previous page"
            aria-label="Previous page"
          >
            ‹
          </button>

          {pageNumbers.map((p, idx) =>
            p === '...' ? (
              <span key={`ellipsis-${idx}`} className="saas-page-ellipsis">
                ...
              </span>
            ) : (
              <button
                key={p}
                type="button"
                className={`saas-page-btn ${p === safePage ? 'active' : ''}`}
                onClick={() => onPageChange(p)}
                aria-current={p === safePage ? 'page' : undefined}
              >
                {p}
              </button>
            )
          )}

          <button
            type="button"
            className="saas-page-btn"
            onClick={() => onPageChange(Math.min(totalPages, safePage + 1))}
            disabled={safePage >= totalPages}
            title="Next page"
            aria-label="Next page"
          >
            ›
          </button>
          <button
            type="button"
            className="saas-page-btn"
            onClick={() => onPageChange(totalPages)}
            disabled={safePage >= totalPages}
            title="Last page"
            aria-label="Last page"
          >
            »
          </button>
        </div>
      </div>
    </div>
  );
}
