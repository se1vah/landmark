import { query } from '@/lib/db';

const VALID_ACTIONS = new Set(['Create', 'Update', 'Delete']);

async function execSql(sql, params = [], connection = null) {
  if (connection) {
    const [rows] = await connection.execute(sql, params);
    return rows;
  }
  return await query(sql, params);
}

/**
 * Resolve the authenticated actor's display name from the backend database/session.
 * - Staff user: staff user's name from `user` table
 * - Company Admin: company name from `company` table
 * Never accepts a created_by value supplied by client payloads.
 */
export async function resolveAuditActor(sessionUser, connection = null) {
  if (!sessionUser || !sessionUser.id) {
    return null;
  }

  if (sessionUser.type === 'staff') {
    const rows = await execSql(
      `SELECT name FROM \`user\` WHERE id = ? LIMIT 1`,
      [Number(sessionUser.id)],
      connection
    );
    const dbName = rows?.[0]?.name;
    const resolved = (dbName || sessionUser.name || sessionUser.email || '').trim();
    return resolved ? resolved.slice(0, 255) : null;
  }

  const rows = await execSql(
    `SELECT company_name FROM \`company\` WHERE id = ? LIMIT 1`,
    [Number(sessionUser.id)],
    connection
  );
  const dbCompanyName = rows?.[0]?.company_name;
  const resolved = (dbCompanyName || sessionUser.company_name || sessionUser.email || '').trim();
  return resolved ? resolved.slice(0, 255) : null;
}

/**
 * Insert a single audit_trail record using parameterized SQL.
 * Always passes through the caller's MySQL transaction connection when provided
 * so failed audit inserts automatically trigger transaction rollback.
 */
export async function logAuditTrail({
  tableName,
  rowId,
  action,
  createdBy = null,
  sessionUser = null,
  connection = null,
}) {
  const cleanTableName = String(tableName || '').trim().slice(0, 255);
  if (!cleanTableName) {
    throw new Error('Audit trail tableName is required.');
  }

  if (!VALID_ACTIONS.has(action)) {
    throw new Error(`Invalid audit trail action: ${action}`);
  }

  const numericRowId = Number(rowId);
  if (!Number.isFinite(numericRowId) || numericRowId <= 0) {
    throw new Error(`Invalid audit trail rowId "${rowId}" for ${cleanTableName}.`);
  }

  const actor =
    createdBy !== null && createdBy !== undefined && String(createdBy).trim() !== ''
      ? String(createdBy).trim().slice(0, 255)
      : await resolveAuditActor(sessionUser, connection);

  const result = await execSql(
    `INSERT INTO \`audit_trail\` (table_name, row_id, action, created_by)
     VALUES (?, ?, ?, ?)`,
    [cleanTableName, numericRowId, action, actor || null],
    connection
  );

  return result?.insertId || null;
}

/**
 * Log multiple audit_trail records sequentially within the same transaction/actor context.
 */
export async function logAuditEntries(
  entries = [],
  { createdBy = null, sessionUser = null, connection = null } = {}
) {
  if (!Array.isArray(entries) || entries.length === 0) return;

  const actor =
    createdBy !== null && createdBy !== undefined && String(createdBy).trim() !== ''
      ? String(createdBy).trim().slice(0, 255)
      : await resolveAuditActor(sessionUser, connection);

  for (const entry of entries) {
    if (!entry || !entry.tableName || !entry.rowId || !entry.action) continue;
    await logAuditTrail({
      tableName: entry.tableName,
      rowId: entry.rowId,
      action: entry.action,
      createdBy: actor,
      connection,
    });
  }
}
