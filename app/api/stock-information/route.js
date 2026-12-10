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
 * GET /api/stock-information
 * Fetches purchased stock records belonging to the logged-in company,
 * grouped by Party (party_id) with SUM(qty) aggregated per material.
 * Original individual purchase records in party_purchased and party_purchased_materials remain untouched.
 */
export async function GET(request) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to view stock information.' },
        { status: 401 }
      );
    }

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const { searchParams } = new URL(request.url);
    const searchQuery = searchParams.get('search')?.trim() || '';

    // 1. Fetch all party_purchased rows for this company (preserving original DB rows)
    const partySql = `
      SELECT 
        pp.id,
        pp.party_id,
        COALESCE(NULLIF(TRIM(p.party_name), ''), 'Unnamed Party') AS party_name,
        pp.contact,
        pp.advance_paid,
        pp.remarks,
        pp.company_id
      FROM \`party_purchased\` pp
      LEFT JOIN \`parties\` p ON p.id = pp.party_id AND p.company_id = pp.company_id
      WHERE pp.company_id = ?
      ORDER BY pp.id ASC
    `;
    const partyRows = await query(partySql, [companyId]);

    if (!partyRows || partyRows.length === 0) {
      return NextResponse.json({
        success: true,
        records: [],
      });
    }

    // 2. Fetch summed material quantities grouped by party_purchased_id, party_id, material_id, material_name
    const materialItems = await query(
      `SELECT 
        ppm.party_purchased_id,
        pp.party_id,
        COALESCE(NULLIF(TRIM(p.party_name), ''), 'Unnamed Party') AS party_name,
        ppm.material_id,
        m.material_name,
        SUM(ppm.qty) AS qty
       FROM \`party_purchased_materials\` ppm
       INNER JOIN \`party_purchased\` pp ON pp.id = ppm.party_purchased_id AND pp.company_id = ppm.company_id
       LEFT JOIN \`parties\` p ON p.id = pp.party_id AND p.company_id = pp.company_id
       INNER JOIN \`material\` m ON m.id = ppm.material_id AND m.company_id = ppm.company_id
       WHERE ppm.company_id = ?
       GROUP BY ppm.party_purchased_id, pp.party_id, p.party_name, ppm.material_id, m.material_name
       ORDER BY ppm.party_purchased_id ASC, ppm.material_id ASC`,
      [companyId]
    );

    // Map per-purchase material items
    const itemsByPurchaseId = new Map();
    (materialItems || []).forEach((item) => {
      const ppId = item.party_purchased_id;
      if (!itemsByPurchaseId.has(ppId)) {
        itemsByPurchaseId.set(ppId, []);
      }
      itemsByPurchaseId.get(ppId).push({
        material_id: Number(item.material_id),
        material_name: item.material_name,
        qty: Number(item.qty) || 0,
      });
    });

    // 3. Aggregate across all purchase records sharing the same Party ID
    const partyGroupsMap = new Map();
    const partyGroups = [];

    partyRows.forEach((row) => {
      const parsedPartyId = row.party_id ? Number(row.party_id) : null;
      const displayName = (row.party_name || '').trim() || 'Unnamed Party';
      const groupKey = parsedPartyId ? `party-${parsedPartyId}` : `unlinked-${row.id}`;

      const purchaseMats = itemsByPurchaseId.get(row.id) || [];
      const purchaseTotalQty = purchaseMats.reduce((sum, m) => sum + m.qty, 0);

      let group = partyGroupsMap.get(groupKey);
      if (!group) {
        group = {
          id: row.id, // First purchase ID as stable primary row key
          party_id: parsedPartyId,
          party_name: displayName,
          contactList: [],
          advance_paid: 0,
          remarksList: [],
          company_id: row.company_id,
          record_ids: [],
          entries_count: 0,
          quantitiesByMaterialId: {},
          materialNamesById: {},
          total_qty: 0,
          purchases: [],
        };
        partyGroupsMap.set(groupKey, group);
        partyGroups.push(group);
      }

      group.record_ids.push(row.id);
      group.entries_count += 1;
      group.advance_paid += parseFloat(row.advance_paid) || 0;

      const trimmedContact = (row.contact || '').trim();
      if (trimmedContact && !group.contactList.includes(trimmedContact)) {
        group.contactList.push(trimmedContact);
      }

      const trimmedRemark = (row.remarks || '').trim();
      if (trimmedRemark && !group.remarksList.includes(trimmedRemark)) {
        group.remarksList.push(trimmedRemark);
      }

      purchaseMats.forEach((m) => {
        group.quantitiesByMaterialId[m.material_id] =
          (group.quantitiesByMaterialId[m.material_id] || 0) + m.qty;
        group.materialNamesById[m.material_id] = m.material_name;
        group.total_qty += m.qty;
      });

      group.purchases.push({
        id: row.id,
        party_id: row.party_id ? Number(row.party_id) : null,
        party_name: (row.party_name || '').trim() || 'Unnamed Party',
        contact: row.contact,
        advance_paid: parseFloat(row.advance_paid) || 0,
        remarks: row.remarks,
        materials: purchaseMats,
        total_qty: purchaseTotalQty,
      });
    });

    let aggregatedRecords = partyGroups.map((group) => {
      const aggregatedMaterials = Object.entries(group.quantitiesByMaterialId).map(([matId, qty]) => ({
        material_id: Number(matId),
        material_name: group.materialNamesById[matId],
        qty: Number(qty) || 0,
      }));

      return {
        id: group.id,
        party_id: group.party_id,
        party_name: group.party_name,
        contact: group.contactList.join(', ') || null,
        advance_paid: group.advance_paid,
        remarks: group.remarksList.join(' | ') || null,
        company_id: group.company_id,
        record_ids: group.record_ids,
        entries_count: group.entries_count,
        materials: aggregatedMaterials,
        quantitiesByMaterialId: group.quantitiesByMaterialId,
        total_qty: group.total_qty,
        purchases: group.purchases,
      };
    });

    // Apply optional search query filter across aggregated party rows
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      aggregatedRecords = aggregatedRecords.filter((rec) => {
        const pName = (rec.party_name || '').toLowerCase();
        const contact = (rec.contact || '').toLowerCase();
        const remarks = (rec.remarks || '').toLowerCase();
        const matMatch = (rec.materials || []).some(
          (m) => (m.material_name || '').toLowerCase().includes(q) && Number(m.qty) > 0
        );
        return pName.includes(q) || contact.includes(q) || remarks.includes(q) || matMatch;
      });
    }

    return NextResponse.json({
      success: true,
      records: aggregatedRecords,
    });
  } catch (error) {
    console.error('GET /api/stock-information error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to retrieve stock information.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/stock-information
 * Creates a new purchased stock record in party_purchased and party_purchased_materials
 * inside a single atomic database transaction.
 */
export async function POST(request) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to add stock.' },
        { status: 401 }
      );
    }

    const permissionError = await requireActionPermission(sessionUser, 'create');
    if (permissionError) return permissionError;

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;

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

    // Verify all selected materials belong to the logged-in company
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

    // 4. Save inside a database transaction
    const insertedId = await withTransaction(async (conn) => {
      const createdBy = await resolveAuditActor(sessionUser, conn);
      const { partyId } = await resolveOrCreateStockParty(conn, {
        companyId,
        partyInput,
        contact,
        createdBy,
        sessionUser,
      });

      const [partyInsert] = await conn.execute(
        `INSERT INTO \`party_purchased\` (
          party_id, contact, advance_paid, remarks, company_id
        ) VALUES (?, ?, ?, ?, ?)`,
        [partyId, contact, advancePaid, remarks, companyId]
      );

      const partyPurchasedId = partyInsert.insertId;
      const auditEntries = [
        { tableName: 'party_purchased', rowId: partyPurchasedId, action: 'Create' },
      ];

      for (const it of validatedItems) {
        const [itemInsert] = await conn.execute(
          `INSERT INTO \`party_purchased_materials\` (
            company_id, party_purchased_id, material_id, qty
          ) VALUES (?, ?, ?, ?)`,
          [companyId, partyPurchasedId, it.material_id, it.qty]
        );
        auditEntries.push({
          tableName: 'party_purchased_materials',
          rowId: itemInsert.insertId,
          action: 'Create',
        });
      }

      await logAuditEntries(auditEntries, { createdBy, connection: conn });

      return partyPurchasedId;
    });

    // 5. Fetch newly created record joined with Party Name for response
    const createdParty = await fetchJoinedPartyPurchased(query, insertedId, companyId);

    const createdMaterials = await query(
      `SELECT ppm.id, ppm.material_id, ppm.qty, m.material_name
       FROM \`party_purchased_materials\` ppm
       INNER JOIN \`material\` m ON m.id = ppm.material_id AND m.company_id = ppm.company_id
       WHERE ppm.party_purchased_id = ? AND ppm.company_id = ?
       ORDER BY ppm.id ASC`,
      [insertedId, companyId]
    );

    return NextResponse.json(
      {
        success: true,
        message: 'Stock record saved successfully.',
        record: {
          ...createdParty,
          advance_paid: parseFloat(createdParty.advance_paid) || 0,
          materials: (createdMaterials || []).map((m) => ({
            id: m.id,
            material_id: Number(m.material_id),
            material_name: m.material_name,
            qty: Number(m.qty) || 0,
          })),
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('POST /api/stock-information error:', error);
    const status = error.status === 400 ? 400 : 500;
    return NextResponse.json(
      {
        success: false,
        code: error.code || (status === 400 ? 'VALIDATION_ERROR' : 'SERVER_ERROR'),
        message: error.message || 'Failed to save stock record.',
      },
      { status }
    );
  }
}
