/**
 * Shared validation & uniqueness helpers for Challan records (`challan.challan_number`).
 */

const MYSQL_INT_MAX = 2147483647;

/**
 * Validates optional integer `challan_number` input.
 * Empty / null / undefined values normalize cleanly to `null`.
 */
export function parseOptionalChallanNumber(raw) {
  if (raw === undefined || raw === null) {
    return { valid: true, value: null };
  }

  const str = String(raw).trim();
  if (str === '') {
    return { valid: true, value: null };
  }

  if (!/^\d+$/.test(str)) {
    return {
      valid: false,
      value: null,
      message: 'Challan Number must be a valid whole number.',
    };
  }

  const num = Number(str);
  if (!Number.isSafeInteger(num) || num > MYSQL_INT_MAX) {
    return {
      valid: false,
      value: null,
      message: 'Challan Number exceeds the supported integer range.',
    };
  }

  return { valid: true, value: num };
}

/**
 * Checks if a non-null `challan_number` is already used by another challan record.
 */
export async function checkChallanNumberUnique(queryFn, challanNumber, excludeId = null) {
  if (challanNumber === null || challanNumber === undefined) {
    return true;
  }

  let sql = `SELECT id FROM \`challan\` WHERE challan_number = ?`;
  const params = [challanNumber];

  if (excludeId !== null && excludeId !== undefined) {
    sql += ` AND id != ?`;
    params.push(Number(excludeId));
  }

  sql += ` LIMIT 1`;
  const rows = await queryFn(sql, params);
  return !rows || rows.length === 0;
}
