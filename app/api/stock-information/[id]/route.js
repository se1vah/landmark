import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query, withTransaction } from '@/lib/db';
import {
  validateStockPartyInput,
  resolveOrCreateStockParty,
  fetchJoinedPartyPurchased,
} from '@/lib/stockInformation';
import { requireActionPermission } from '@/lib/permissions';
import { resolveAuditActor, logAuditEntries } from '@/lib/auditTrail';

/**
 * GET /api/stock-information/[id]
 * Fetches individual purchased stock details belonging to the logged-in company,
 * plus aggregated party summary and purchase history for that party (party_id).
 */
export async function GET(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to view stock details.' },
        { status: 401 }
      );
    }

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const resolvedParams = await params;
    const stockId = Number(resolvedParams.id);

    if (!stockId || isNaN(stockId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid stock record ID.' },
        { status: 400 }
      );
    }

    const baseParty = await fetchJoinedPartyPurchased(query, stockId, companyId);

    if (!baseParty) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Stock record not found in your company.' },
        { status: 404 }
      );
    }

    // Fetch all purchase records with the same Party ID for aggregated view
    const allPartyPurchases = baseParty.party_id
      ? await query(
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
           WHERE pp.company_id = ? AND pp.party_id = ?
           ORDER BY pp.id ASC`,
          [companyId, baseParty.party_id]
        )
      : [baseParty];

    const purchaseIds = allPartyPurchases.map((p) => p.id);
    const placeholders = purchaseIds.map(() => '?').join(',');

    // Aggregated material totals across all entries for this party
    const aggregatedMaterialRows = await query(
      `SELECT 
        ppm.material_id,
        m.material_name,
        SUM(ppm.qty) AS qty
       FROM \`party_purchased_materials\` ppm
       INNER JOIN \`material\` m ON m.id = ppm.material_id AND m.company_id = ppm.company_id
       WHERE ppm.party_purchased_id IN (${placeholders}) AND ppm.company_id = ?
       GROUP BY ppm.material_id, m.material_name
       ORDER BY m.material_name ASC`,
      [...purchaseIds, companyId]
    );

    // Per-purchase material breakdown
    const perPurchaseRows = await query(
      `SELECT 
        ppm.party_purchased_id,
        ppm.material_id,
        m.material_name,
        SUM(ppm.qty) AS qty
       FROM \`party_purchased_materials\` ppm
       INNER JOIN \`material\` m ON m.id = ppm.material_id AND m.company_id = ppm.company_id
       WHERE ppm.party_purchased_id IN (${placeholders}) AND ppm.company_id = ?
       GROUP BY ppm.party_purchased_id, ppm.material_id, m.material_name
       ORDER BY ppm.party_purchased_id ASC, ppm.material_id ASC`,
      [...purchaseIds, companyId]
    );

    const matsByPurchase = new Map();
    (perPurchaseRows || []).forEach((r) => {
      if (!matsByPurchase.has(r.party_purchased_id)) {
        matsByPurchase.set(r.party_purchased_id, []);
      }
      matsByPurchase.get(r.party_purchased_id).push({
        material_id: Number(r.material_id),
        material_name: r.material_name,
        qty: Number(r.qty) || 0,
      });
    });

    const materials = (aggregatedMaterialRows || []).map((m) => ({
      material_id: Number(m.material_id),
      material_name: m.material_name,
      qty: Number(m.qty) || 0,
    }));

    const contactList = [];
    const remarksList = [];
    let totalAdvancePaid = 0;

    const purchases = allPartyPurchases.map((p) => {
      const c = (p.contact || '').trim();
      if (c && !contactList.includes(c)) contactList.push(c);
      const r = (p.remarks || '').trim();
      if (r && !remarksList.includes(r)) remarksList.push(r);
      const adv = parseFloat(p.advance_paid) || 0;
      totalAdvancePaid += adv;
      const pMats = matsByPurchase.get(p.id) || [];
      return {
        id: p.id,
        party_id: p.party_id ? Number(p.party_id) : null,
        party_name: (p.party_name || '').trim() || 'Unnamed Party',
        contact: p.contact,
        advance_paid: adv,
        remarks: p.remarks,
        materials: pMats,
        total_qty: pMats.reduce((sum, m) => sum + m.qty, 0),
      };
    });

    const totalQty = materials.reduce((sum, m) => sum + m.qty, 0);

    return NextResponse.json({
      success: true,
      record: {
        id: baseParty.id,
        party_id: baseParty.party_id ? Number(baseParty.party_id) : null,
        party_name: (baseParty.party_name || '').trim() || 'Unnamed Party',
        contact: contactList.join(', ') || null,
        advance_paid: totalAdvancePaid,
        remarks: remarksList.join(' | ') || null,
        record_ids: purchaseIds,
        entries_count: purchaseIds.length,
        materials,
        total_qty: totalQty,
        purchases,
      },
    });
  } catch (error) {
    console.error('GET /api/stock-information/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to retrieve stock details.' },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/stock-information/[id]
 * Updates a single individual purchase entry in party_purchased and its related rows in party_purchased_materials
 * inside a single atomic transaction restricted to the logged-in company.
 */
export async function PUT(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to update purchase entries.' },
        { status: 401 }
      );
    }

    const permissionError = await requireActionPermission(sessionUser, 'edit');
    if (permissionError) return permissionError;

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const resolvedParams = await params;
    const stockId = Number(resolvedParams.id);

    if (!stockId || isNaN(stockId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid stock record ID.' },
        { status: 400 }
      );
    }

    const existingRows = await query(
      `SELECT id FROM \`party_purchased\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [stockId, companyId]
    );

    if (!existingRows || existingRows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Purchase entry not found in your company.' },
        { status: 404 }
      );
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, code: 'INVALID_JSON', message: 'Invalid JSON payload.' },
        { status: 400 }
      );
    }

    // 1. Validate Party ID or Party Name
    const partyInput = validateStockPartyInput(body);
    if (partyInput.error) {
      return NextResponse.json(
        { success: false, ...partyInput.error },
        { status: 400 }
      );
    }

    // 2. Validate Contact, Advance Paid, Remarks
    const contact = body.contact ? String(body.contact).trim().slice(0, 100) : null;
    const remarks = body.remarks ? String(body.remarks).trim() : null;

    let advancePaid = 0.0;
    if (body.advance_paid !== undefined && body.advance_paid !== null && String(body.advance_paid).trim() !== '') {
      advancePaid = parseFloat(body.advance_paid);
      if (isNaN(advancePaid) || advancePaid < 0) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'Advance Paid must be a valid non-negative number.' },
          { status: 400 }
        );
      }
    }

    // 3. Validate Materials array
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'At least one material item is required.' },
        { status: 400 }
      );
    }

    const seenMaterialIds = new Set();
    const materialIds = [];

    for (let i = 0; i < rawItems.length; i++) {
      const item = rawItems[i];
      const matId = Number(item.material_id);
      if (!matId || isNaN(matId) || matId <= 0) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: `Please select a valid material for row #${i + 1}.` },
          { status: 400 }
        );
      }
      if (seenMaterialIds.has(matId)) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'Duplicate material selected. Each material can only be added once.' },
          { status: 400 }
        );
      }
      seenMaterialIds.add(matId);
      materialIds.push(matId);
    }

    const placeholders = materialIds.map(() => '?').join(',');
    const companyMaterials = await query(
      `SELECT id, material_name
       FROM \`material\`
       WHERE id IN (${placeholders}) AND company_id = ?`,
      [...materialIds, companyId]
    );

    const materialMap = new Map();
    (companyMaterials || []).forEach((m) => {
      materialMap.set(Number(m.id), m);
    });

    const validatedItems = [];
    for (let i = 0; i < rawItems.length; i++) {
      const item = rawItems[i];
      const matId = Number(item.material_id);

      if (!materialMap.has(matId)) {
        return NextResponse.json(
          {
            success: false,
            code: 'INVALID_MATERIAL',
            message: `Row #${i + 1} references a material that does not exist or does not belong to your company.`,
          },
          { status: 400 }
        );
      }

      const rawQty = item.qty;
      if (rawQty === undefined || rawQty === null || String(rawQty).trim() === '') {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: `Quantity for row #${i + 1} is required.` },
          { status: 400 }
        );
      }

      const qty = Number(rawQty);
      if (!Number.isInteger(qty) || qty <= 0) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: `Quantity for "${materialMap.get(matId).material_name}" must be a positive whole number.` },
          { status: 400 }
        );
      }

      validatedItems.push({
        material_id: matId,
        material_name: materialMap.get(matId).material_name,
        qty,
      });
    }

    // 4. Update only this purchase entry and its materials inside an atomic transaction
    const resolvedPartyName = await withTransaction(async (conn) => {
      const createdBy = await resolveAuditActor(sessionUser, conn);
      const { partyId, partyName } = await resolveOrCreateStockParty(conn, {
        companyId,
        partyInput,
        contact,
        createdBy,
        sessionUser,
      });

      await conn.execute(
        `UPDATE \`party_purchased\`
         SET party_id = ?, contact = ?, advance_paid = ?, remarks = ?
         WHERE id = ? AND company_id = ?`,
        [partyId, contact, advancePaid, remarks, stockId, companyId]
      );

      const [oldMaterialRows] = await conn.execute(
        `SELECT id FROM \`party_purchased_materials\` WHERE party_purchased_id = ? AND company_id = ?`,
        [stockId, companyId]
      );

      await conn.execute(
        `DELETE FROM \`party_purchased_materials\` WHERE party_purchased_id = ? AND company_id = ?`,
        [stockId, companyId]
      );

      const auditEntries = [
        { tableName: 'party_purchased', rowId: stockId, action: 'Update' },
        ...(oldMaterialRows || []).map((row) => ({
          tableName: 'party_purchased_materials',
          rowId: row.id,
          action: 'Delete',
        })),
      ];

      for (const it of validatedItems) {
        const [itemInsert] = await conn.execute(
          `INSERT INTO \`party_purchased_materials\` (
            company_id, party_purchased_id, material_id, qty
          ) VALUES (?, ?, ?, ?)`,
          [companyId, stockId, it.material_id, it.qty]
        );
        auditEntries.push({
          tableName: 'party_purchased_materials',
          rowId: itemInsert.insertId,
          action: 'Create',
        });
      }

      await logAuditEntries(auditEntries, { createdBy, connection: conn });

      return partyName;
    });

    const updatedParty = await fetchJoinedPartyPurchased(query, stockId, companyId);

    const updatedMaterials = await query(
      `SELECT ppm.id, ppm.material_id, ppm.qty, m.material_name
       FROM \`party_purchased_materials\` ppm
       INNER JOIN \`material\` m ON m.id = ppm.material_id AND m.company_id = ppm.company_id
       WHERE ppm.party_purchased_id = ? AND ppm.company_id = ?
       ORDER BY ppm.id ASC`,
      [stockId, companyId]
    );

    return NextResponse.json({
      success: true,
      message: `Purchase entry for "${resolvedPartyName}" updated successfully.`,
      record: {
        ...updatedParty,
        advance_paid: parseFloat(updatedParty.advance_paid) || 0,
        materials: (updatedMaterials || []).map((m) => ({
          id: m.id,
          material_id: Number(m.material_id),
          material_name: m.material_name,
          qty: Number(m.qty) || 0,
        })),
      },
    });
  } catch (error) {
    console.error('PUT /api/stock-information/[id] error:', error);
    const status = error.status === 400 ? 400 : 500;
    return NextResponse.json(
      {
        success: false,
        code: error.code || (status === 400 ? 'VALIDATION_ERROR' : 'SERVER_ERROR'),
        message: error.message || 'Failed to update purchase entry.',
      },
      { status }
    );
  }
}

/**
 * DELETE /api/stock-information/[id]
 * Deletes either a single purchased stock record (?scope=single)
 * or all purchased stock records matching the party (?scope=party, default when deleting aggregated party row).
 */
export async function DELETE(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to delete stock records.' },
        { status: 401 }
      );
    }

    const permissionError = await requireActionPermission(sessionUser, 'delete');
    if (permissionError) return permissionError;

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const resolvedParams = await params;
    const stockId = Number(resolvedParams.id);
    const { searchParams } = new URL(request.url);
    const scope = searchParams.get('scope') || 'single';

    if (!stockId || isNaN(stockId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid stock record ID.' },
        { status: 400 }
      );
    }

    const existingPartyRow = await fetchJoinedPartyPurchased(query, stockId, companyId);

    if (!existingPartyRow) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Stock record not found in your company.' },
        { status: 404 }
      );
    }

    const partyId = existingPartyRow.party_id;
    const partyName = existingPartyRow.party_name;

    await withTransaction(async (conn) => {
      const auditEntries = [];

      if (scope === 'party' && partyId) {
        const [matchingRows] = await conn.execute(
          `SELECT id FROM \`party_purchased\` WHERE company_id = ? AND party_id = ?`,
          [companyId, partyId]
        );
        const idsToDelete = (matchingRows || []).map((r) => r.id);
        if (idsToDelete.length > 0) {
          const placeholders = idsToDelete.map(() => '?').join(',');
          const [materialRows] = await conn.execute(
            `SELECT id FROM \`party_purchased_materials\` WHERE party_purchased_id IN (${placeholders}) AND company_id = ?`,
            [...idsToDelete, companyId]
          );
          await conn.execute(
            `DELETE FROM \`party_purchased_materials\` WHERE party_purchased_id IN (${placeholders}) AND company_id = ?`,
            [...idsToDelete, companyId]
          );
          await conn.execute(
            `DELETE FROM \`party_purchased\` WHERE id IN (${placeholders}) AND company_id = ?`,
            [...idsToDelete, companyId]
          );
          for (const mRow of materialRows || []) {
            auditEntries.push({ tableName: 'party_purchased_materials', rowId: mRow.id, action: 'Delete' });
          }
          for (const ppId of idsToDelete) {
            auditEntries.push({ tableName: 'party_purchased', rowId: ppId, action: 'Delete' });
          }
        }
      } else {
        const [materialRows] = await conn.execute(
          `SELECT id FROM \`party_purchased_materials\` WHERE party_purchased_id = ? AND company_id = ?`,
          [stockId, companyId]
        );
        await conn.execute(
          `DELETE FROM \`party_purchased_materials\` WHERE party_purchased_id = ? AND company_id = ?`,
          [stockId, companyId]
        );
        await conn.execute(
          `DELETE FROM \`party_purchased\` WHERE id = ? AND company_id = ?`,
          [stockId, companyId]
        );
        for (const mRow of materialRows || []) {
          auditEntries.push({ tableName: 'party_purchased_materials', rowId: mRow.id, action: 'Delete' });
        }
        auditEntries.push({ tableName: 'party_purchased', rowId: stockId, action: 'Delete' });
      }

      await logAuditEntries(auditEntries, { sessionUser, connection: conn });
    });

    return NextResponse.json({
      success: true,
      message:
        scope === 'party'
          ? `All stock records for "${partyName}" deleted successfully.`
          : `Stock entry for "${partyName}" deleted successfully.`,
      deletedId: stockId,
    });
  } catch (error) {
    console.error('DELETE /api/stock-information/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to delete stock record.' },
      { status: 500 }
    );
  }
}
