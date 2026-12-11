import { query } from '@/lib/db';

const GLOBAL_SUBSCRIBERS_KEY = '__staffLogoutSubscribers';
const GLOBAL_TABLE_READY_KEY = '__staffLogoutTableReadyPromise';

function getSubscribersMap() {
  if (!globalThis[GLOBAL_SUBSCRIBERS_KEY]) {
    globalThis[GLOBAL_SUBSCRIBERS_KEY] = new Map();
  }
  return globalThis[GLOBAL_SUBSCRIBERS_KEY];
}

/**
 * Lazily ensures the shared `staff_logout_events` table exists in MySQL
 * so all-staff-logout signals synchronize across different systems, workers,
 * and server processes sharing the same database.
 */
export async function ensureStaffLogoutTable() {
  if (!globalThis[GLOBAL_TABLE_READY_KEY]) {
    globalThis[GLOBAL_TABLE_READY_KEY] = query(
      `CREATE TABLE IF NOT EXISTS \`staff_logout_events\` (
         \`company_id\` INT NOT NULL PRIMARY KEY,
         \`logout_version\` BIGINT NOT NULL DEFAULT 0,
         \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
       )`
    ).catch((err) => {
      globalThis[GLOBAL_TABLE_READY_KEY] = null;
      console.error('Failed to ensure staff_logout_events table:', err?.message || err);
      return null;
    });
  }
  return globalThis[GLOBAL_TABLE_READY_KEY];
}

/**
 * Returns the latest persisted staff logout version for a company.
 */
export async function getCompanyStaffLogoutVersion(companyId) {
  const numericCompanyId = Number(companyId);
  if (!numericCompanyId || isNaN(numericCompanyId)) return 0;

  try {
    await ensureStaffLogoutTable();
    const rows = await query(
      `SELECT logout_version FROM \`staff_logout_events\` WHERE company_id = ? LIMIT 1`,
      [numericCompanyId]
    );
    return Number(rows?.[0]?.logout_version || 0);
  } catch (err) {
    console.error('getCompanyStaffLogoutVersion error:', err?.message || err);
    return 0;
  }
}

/**
 * Atomically increments the persisted staff logout version for a company
 * so every active staff session (across any machine or process) with an older
 * version receives the force-logout signal.
 */
export async function incrementCompanyStaffLogoutVersion(companyId) {
  const numericCompanyId = Number(companyId);
  if (!numericCompanyId || isNaN(numericCompanyId)) return null;

  try {
    await ensureStaffLogoutTable();
    await query(
      `INSERT INTO \`staff_logout_events\` (company_id, logout_version, updated_at)
       VALUES (?, 1, NOW())
       ON DUPLICATE KEY UPDATE
         logout_version = logout_version + 1,
         updated_at = NOW()`,
      [numericCompanyId]
    );
    const rows = await query(
      `SELECT logout_version FROM \`staff_logout_events\` WHERE company_id = ? LIMIT 1`,
      [numericCompanyId]
    );
    return Number(rows?.[0]?.logout_version || 1);
  } catch (err) {
    console.error('incrementCompanyStaffLogoutVersion error:', err?.message || err);
    return null;
  }
}

/**
 * Subscribe an active SSE staff connection for a specific company.
 * Returns an unsubscribe cleanup callback.
 */
export function addStaffSubscriber(companyId, listener) {
  const key = Number(companyId);
  const map = getSubscribersMap();
  if (!map.has(key)) {
    map.set(key, new Set());
  }
  const set = map.get(key);
  set.add(listener);

  return () => {
    set.delete(listener);
    if (set.size === 0) {
      map.delete(key);
    }
  };
}

/**
 * Emit a force-logout event to all connected staff SSE streams for a company.
 * Returns the number of connected streams notified in this process.
 */
export function emitAllStaffLogout(companyId, payload = {}) {
  const key = Number(companyId);
  const map = getSubscribersMap();
  const set = map.get(key);
  if (!set || set.size === 0) {
    return 0;
  }

  let delivered = 0;
  for (const listener of Array.from(set)) {
    try {
      listener(payload);
      delivered += 1;
    } catch {
      set.delete(listener);
    }
  }
  return delivered;
}
