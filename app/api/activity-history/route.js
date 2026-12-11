import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query } from '@/lib/db';

export const dynamic = 'force-dynamic';

const VALID_ACTIONS = new Set(['Create', 'Update', 'Delete']);

const COMPANY_SCOPED_TABLES = [
  'parties',
  'site',
  'material',
  'party_purchased',
  'party_purchased_materials',
  'quotation',
  'challan',
  'invoices',
  'payments',
  'user',
  'user_role_types',
];

function buildCompanyAuditScope(companyId, companyName) {
  const sameCompanySubqueries = COMPANY_SCOPED_TABLES.map(
    (tbl) =>
      `(aud.table_name = '${tbl}' AND EXISTS (SELECT 1 FROM \`${tbl}\` t WHERE t.id = aud.row_id AND t.company_id = ?))`
  );

  const otherCompanySubqueries = COMPANY_SCOPED_TABLES.map(
    (tbl) =>
      `(aud.table_name = '${tbl}' AND EXISTS (SELECT 1 FROM \`${tbl}\` t WHERE t.id = aud.row_id AND t.company_id <> ?))`
  );

  const sql = `(
    (aud.table_name = 'company' AND aud.row_id = ?)
    OR ${sameCompanySubqueries.join('\n    OR ')}
    OR (
      (
        (? <> '' AND aud.created_by = ?)
        OR aud.created_by IN (SELECT name FROM \`user\` WHERE company_id = ?)
      )
      AND NOT (
        (aud.table_name = 'company' AND EXISTS (SELECT 1 FROM \`company\` t WHERE t.id = aud.row_id AND t.id <> ?))
        OR ${otherCompanySubqueries.join('\n        OR ')}
      )
    )
  )`;

  const safeCompanyName = (companyName || '').trim();
  const params = [
    companyId,
    ...COMPANY_SCOPED_TABLES.map(() => companyId),
    safeCompanyName,
    safeCompanyName,
    companyId,
    companyId,
    ...COMPANY_SCOPED_TABLES.map(() => companyId),
  ];

  return { sql, params };
}

/**
 * GET /api/activity-history
 * Fetches audit_trail records scoped to the authenticated user's company,
 * sorted newest first, with search, column filters, and pagination.
 */
export async function GET(request) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to view activity history.' },
        { status: 401 }
      );
    }

    if (sessionUser.type === 'staff' || (sessionUser.type && sessionUser.type !== 'company')) {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', message: 'Only company accounts can view activity history.' },
        { status: 403 }
      );
    }

    const companyId = Number(sessionUser.company_id || sessionUser.companyId || sessionUser.id);
    if (!companyId || isNaN(companyId)) {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', message: 'Unable to determine company context.' },
        { status: 403 }
      );
    }

    const companyRows = await query(
      `SELECT company_name FROM \`company\` WHERE id = ? LIMIT 1`,
      [companyId]
    );
    const companyName = companyRows?.[0]?.company_name || sessionUser.company_name || '';

    const { searchParams } = new URL(request.url);
    const search = (searchParams.get('search') || '').trim();
    const tableName = (searchParams.get('table_name') || '').trim();
    const action = (searchParams.get('action') || '').trim();
    const createdBy = (searchParams.get('created_by') || '').trim();
    const createdDate = (searchParams.get('created_date') || '').trim();
    const fromDate = (searchParams.get('from_date') || '').trim();
    const toDate = (searchParams.get('to_date') || '').trim();

    const parsedPage = parseInt(searchParams.get('page') || '1', 10);
    const parsedPageSize = parseInt(searchParams.get('pageSize') || '25', 10);
    const safePage = Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;
    const safePageSize =
      Number.isInteger(parsedPageSize) && parsedPageSize > 0
        ? Math.min(parsedPageSize, 100)
        : 25;

    const baseScope = buildCompanyAuditScope(companyId, companyName);
    const displayRowIdExpr = `CASE
      WHEN aud.table_name = 'invoices' AND aud.row_id IS NOT NULL THEN
        CONCAT('INV', IF(CHAR_LENGTH(CAST(aud.row_id AS CHAR)) >= 4, CAST(aud.row_id AS CHAR), LPAD(CAST(aud.row_id AS CHAR), 4, '0')))
      WHEN aud.table_name = 'challan' THEN
        COALESCE(CAST(c.challan_number AS CHAR), CAST(aud.row_id AS CHAR))
      ELSE CAST(aud.row_id AS CHAR)
    END`;
    const challanJoinSql = `LEFT JOIN \`challan\` c ON aud.table_name = 'challan' AND c.id = aud.row_id AND c.company_id = ?`;

    const whereClauses = [baseScope.sql];
    const queryParams = [companyId, ...baseScope.params];

    if (tableName && tableName !== 'ALL') {
      whereClauses.push(`aud.table_name = ?`);
      queryParams.push(tableName);
    }

    if (action && action !== 'ALL' && VALID_ACTIONS.has(action)) {
      whereClauses.push(`aud.action = ?`);
      queryParams.push(action);
    }

    if (createdBy && createdBy !== 'ALL') {
      whereClauses.push(`aud.created_by = ?`);
      queryParams.push(createdBy);
    }

    if (createdDate && /^\d{4}-\d{2}-\d{2}$/.test(createdDate)) {
      whereClauses.push(`DATE(aud.created_at) = ?`);
      queryParams.push(createdDate);
    } else {
      if (fromDate && /^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
        whereClauses.push(`DATE(aud.created_at) >= ?`);
        queryParams.push(fromDate);
      }
      if (toDate && /^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
        whereClauses.push(`DATE(aud.created_at) <= ?`);
        queryParams.push(toDate);
      }
    }

    if (search) {
      const likeTerm = `%${search.toLowerCase()}%`;
      whereClauses.push(`(
        CAST(aud.id AS CHAR) LIKE ?
        OR LOWER(COALESCE(aud.table_name, '')) LIKE ?
        OR CAST(aud.row_id AS CHAR) LIKE ?
        OR LOWER(COALESCE(${displayRowIdExpr}, '')) LIKE ?
        OR LOWER(COALESCE(aud.action, '')) LIKE ?
        OR LOWER(COALESCE(aud.created_by, '')) LIKE ?
        OR DATE_FORMAT(aud.created_at, '%Y-%m-%d %H:%i:%s') LIKE ?
        OR LOWER(DATE_FORMAT(aud.created_at, '%d %b %Y')) LIKE ?
      )`);
      queryParams.push(
        likeTerm,
        likeTerm,
        likeTerm,
        likeTerm,
        likeTerm,
        likeTerm,
        likeTerm,
        likeTerm
      );
    }

    const whereSql = whereClauses.join(' AND ');

    const [countRows, tableOptionRows, actorOptionRows] = await Promise.all([
      query(
        `SELECT COUNT(*) AS total
         FROM \`audit_trail\` aud
         ${challanJoinSql}
         WHERE ${whereSql}`,
        queryParams
      ),
      query(
        `SELECT DISTINCT aud.table_name
         FROM \`audit_trail\` aud
         WHERE ${baseScope.sql}
         ORDER BY aud.table_name ASC`,
        baseScope.params
      ),
      query(
        `SELECT DISTINCT aud.created_by
         FROM \`audit_trail\` aud
         WHERE ${baseScope.sql}
           AND aud.created_by IS NOT NULL
           AND TRIM(aud.created_by) <> ''
         ORDER BY aud.created_by ASC`,
        baseScope.params
      ),
    ]);

    const totalItems = Number(countRows?.[0]?.total || 0);
    const totalPages = Math.max(1, Math.ceil(totalItems / safePageSize));
    const effectivePage = Math.min(safePage, totalPages);
    const offset = (effectivePage - 1) * safePageSize;

    const records = await query(
      `SELECT
         aud.id,
         aud.table_name,
         aud.row_id,
         ${displayRowIdExpr} AS display_row_id,
         aud.action,
         aud.created_by,
         DATE_FORMAT(aud.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
       FROM \`audit_trail\` aud
       ${challanJoinSql}
       WHERE ${whereSql}
       ORDER BY aud.created_at DESC, aud.id DESC
       LIMIT ${safePageSize} OFFSET ${offset}`,
      queryParams
    );

    return NextResponse.json({
      success: true,
      records: records || [],
      totalItems,
      page: effectivePage,
      pageSize: safePageSize,
      filterOptions: {
        tableNames: (tableOptionRows || []).map((r) => r.table_name).filter(Boolean),
        actions: ['Create', 'Update', 'Delete'],
        createdByList: (actorOptionRows || []).map((r) => r.created_by).filter(Boolean),
      },
    });
  } catch (error) {
    console.error('GET /api/activity-history error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to load activity history.' },
      { status: 500 }
    );
  }
}
