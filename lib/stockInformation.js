import { logAuditTrail } from '@/lib/auditTrail';

/**
 * Shared helpers for Stock Information API routes (party_purchased <-> parties resolution).
 */

/**
 * Validates incoming party_id or party_name before opening a transaction.
 */
export function validateStockPartyInput(body) {
  const rawPartyId = body?.party_id;
  if (rawPartyId !== undefined && rawPartyId !== null && String(rawPartyId).trim() !== '') {
    const parsedId = Number(rawPartyId);
    if (!Number.isInteger(parsedId) || parsedId <= 0) {
      return {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid Party selection.',
        },
      };
    }
    return { hasPartyId: true, partyId: parsedId, partyName: '' };
  }

  const partyName = body?.party_name ? String(body.party_name).trim() : '';
  if (!partyName) {
    return {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Party Name is required.',
      },
    };
  }
  if (partyName.length > 100) {
    return {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Party Name cannot exceed 100 characters.',
      },
    };
  }

  return { hasPartyId: false, partyId: null, partyName };
}

/**
 * Resolves a valid party_id from `parties` inside an active transaction.
 * If only party_name was supplied (custom entry), finds a matching party or creates a Vendor row.
 */
export async function resolveOrCreateStockParty(
  conn,
  { companyId, partyInput, contact = null, createdBy = null, sessionUser = null }
) {
  if (partyInput.hasPartyId) {
    const [rows] = await conn.execute(
      `SELECT id, party_name
       FROM \`parties\`
       WHERE id = ? AND company_id = ?
       LIMIT 1`,
      [partyInput.partyId, companyId]
    );

    if (!rows || rows.length === 0) {
      const err = new Error('Selected party was not found in your company.');
      err.status = 400;
      err.code = 'VALIDATION_ERROR';
      throw err;
    }

    return {
      partyId: Number(rows[0].id),
      partyName: (rows[0].party_name || '').trim() || 'Unnamed Party',
    };
  }

  const [existingRows] = await conn.execute(
    `SELECT id, party_name
     FROM \`parties\`
     WHERE company_id = ? AND TRIM(LOWER(party_name)) = TRIM(LOWER(?))
     ORDER BY CASE WHEN type = 'Vendor' THEN 0 ELSE 1 END, id ASC
     LIMIT 1`,
    [companyId, partyInput.partyName]
  );

  if (existingRows && existingRows.length > 0) {
    return {
      partyId: Number(existingRows[0].id),
      partyName: (existingRows[0].party_name || '').trim() || partyInput.partyName,
    };
  }

  const safeMobile = contact ? String(contact).trim().slice(0, 10) || null : null;
  const [insertRes] = await conn.execute(
    `INSERT INTO \`parties\` (
      company_id, party_name, type, gst_registration_type, mobile
    ) VALUES (?, ?, 'Vendor', 'Unregistered', ?)`,
    [companyId, partyInput.partyName, safeMobile]
  );

  await logAuditTrail({
    tableName: 'parties',
    rowId: insertRes.insertId,
    action: 'Create',
    createdBy,
    sessionUser,
    connection: conn,
  });

  return {
    partyId: Number(insertRes.insertId),
    partyName: partyInput.partyName,
  };
}

/**
 * Fetches a single party_purchased row joined with its party name from `parties`.
 */
export async function fetchJoinedPartyPurchased(queryFn, stockId, companyId) {
  const rows = await queryFn(
    `SELECT
       pp.id,
       pp.party_id,
       COALESCE(NULLIF(TRIM(p.party_name), ''), 'Unnamed Party') AS party_name,
       pp.contact,
       pp.advance_paid,
       pp.remarks,
       pp.company_id
     FROM \`party_purchased\` pp
     LEFT JOIN \`parties\` p ON p.id = pp.party_id AND p.company_id = pp.company_id
     WHERE pp.id = ? AND pp.company_id = ?
     LIMIT 1`,
    [stockId, companyId]
  );

  return rows?.[0] || null;
}
