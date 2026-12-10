import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query, withTransaction } from '@/lib/db';
import { toMySqlDateTime } from '@/lib/dateTime';
import { calculateTaxableAmount } from '@/lib/quotations';
import { requireActionPermission } from '@/lib/permissions';
import { logAuditTrail } from '@/lib/auditTrail';

/**
 * GET /api/quotations/[id]
 * Retrieves complete quotation details including associated quotation items.
 */
export async function GET(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to view quotation.' },
        { status: 401 }
      );
    }

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const resolvedParams = await params;
    const quotationNumber = Number(resolvedParams.id);

    if (!quotationNumber || isNaN(quotationNumber)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid quotation number.' },
        { status: 400 }
      );
    }

    const quotationRows = await query(
      `SELECT q.*,
              p.mobile AS party_mobile,
              p.party_name AS party_name_joined,
              p.gst_registration_type AS party_gst_registration_type,
              p.gst_number AS party_gst_number,
              s.site_address1,
              s.site_address_line2,
              s.place AS site_place,
              s.state AS site_state,
              s.pincode AS site_pincode,
              s.SGST_CGST AS site_sgst_cgst,
              s.IGST AS site_igst,
              s.gst_rate AS site_gst_rate,
              s.sez AS site_sez,
              s.ship_to_gstin AS site_ship_to_gstin
       FROM \`quotation\` q
       LEFT JOIN \`parties\` p 
         ON (p.id = q.party_id OR (q.party_id IS NULL AND TRIM(LOWER(p.party_name)) = TRIM(LOWER(q.customer_name))))
         AND p.company_id = q.company_id
       LEFT JOIN \`site\` s
         ON s.id = q.site_id AND s.company_id = q.company_id
       WHERE q.id = ? AND q.company_id = ?
       LIMIT 1`,
      [quotationNumber, companyId]
    );

    if (!quotationRows || quotationRows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Quotation not found in your company.' },
        { status: 404 }
      );
    }

    const quotation = quotationRows[0];

    const items = await query(
      `SELECT qi.*, m.material_name, m.per_day_rate, m.per_month_rate
       FROM \`quotation_items\` qi
       JOIN \`material\` m ON m.id = qi.material_id AND m.company_id = qi.company_id
       WHERE qi.quotation_id = ? AND qi.company_id = ?
       ORDER BY qi.id ASC`,
      [quotationNumber, companyId]
    );

    return NextResponse.json({
      success: true,
      quotation: {
        ...quotation,
        party_id: quotation.party_id,
        site_id: quotation.site_id,
        customer_name: quotation.customer_name || quotation.party_name_joined || '',
        party_mobile: quotation.party_mobile || '',
        mobile_number: quotation.party_mobile || '',
        site_sgst_cgst: Boolean(quotation.site_sgst_cgst),
        site_igst: Boolean(quotation.site_igst),
        site_sez: Boolean(quotation.site_sez),
        total_deposit_amount: quotation.total_deposite_amount,
        taxable_amount: calculateTaxableAmount(quotation),
        items: items || [],
      },
    });
  } catch (error) {
    console.error('GET /api/quotations/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to retrieve quotation.' },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/quotations/[id]
 * Updates quotation details and quotation items using a database transaction.
 */
export async function PUT(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to update quotation.' },
        { status: 401 }
      );
    }

    const permissionError = await requireActionPermission(sessionUser, 'edit');
    if (permissionError) return permissionError;

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const resolvedParams = await params;
    const quotationNumber = Number(resolvedParams.id);

    if (!quotationNumber || isNaN(quotationNumber)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid quotation number.' },
        { status: 400 }
      );
    }

    // Verify existing quotation exists and belongs to company
    const existing = await query(
      `SELECT * FROM \`quotation\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [quotationNumber, companyId]
    );

    if (!existing || existing.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Quotation not found in your company.' },
        { status: 404 }
      );
    }

    const currentQ = existing[0];

    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, code: 'INVALID_JSON', message: 'Invalid JSON payload.' },
        { status: 400 }
      );
    }

    // 1. Resolve / Validate party_id and customer_name
    let finalPartyId = currentQ.party_id;
    let finalCustomerName = currentQ.customer_name;

    if (body.party_id !== undefined && body.party_id !== null && body.party_id !== '') {
      const partyId = Number(body.party_id);
      if (isNaN(partyId) || partyId <= 0 || !Number.isInteger(partyId)) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'party_id must be a valid positive integer.' },
          { status: 400 }
        );
      }

      const partyRows = await query(
        `SELECT id, party_name FROM \`parties\` WHERE id = ? AND company_id = ? LIMIT 1`,
        [partyId, companyId]
      );

      if (!partyRows || partyRows.length === 0) {
        return NextResponse.json(
          { success: false, code: 'INVALID_PARTY', message: 'The specified party_id does not exist or does not belong to your company.' },
          { status: 400 }
        );
      }

      finalPartyId = partyId;
      finalCustomerName = body.customer_name ? String(body.customer_name).trim() : partyRows[0].party_name;
    } else if (body.customer_name !== undefined) {
      const customerName = String(body.customer_name).trim();
      if (!customerName) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'Customer Name is required.' },
          { status: 400 }
        );
      }
      if (customerName.length > 150) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'Customer Name cannot exceed 150 characters.' },
          { status: 400 }
        );
      }

      // Verify party exists in parties table for this company (Custom customer names are not allowed)
      const partyCheck = await query(
        `SELECT id, party_name FROM \`parties\` WHERE TRIM(LOWER(party_name)) = TRIM(LOWER(?)) AND company_id = ? LIMIT 1`,
        [customerName, companyId]
      );
      if (!partyCheck || partyCheck.length === 0) {
        return NextResponse.json(
          { success: false, code: 'INVALID_CUSTOMER', message: 'Customer Name must match an existing party. Custom customer names are not allowed.' },
          { status: 400 }
        );
      }
      finalPartyId = partyCheck[0].id;
      finalCustomerName = partyCheck[0].party_name;
    }

    // 2. Resolve / Validate site_id
    let finalSiteId = currentQ.site_id;

    if (body.site_id !== undefined && body.site_id !== null && body.site_id !== '') {
      const siteId = Number(body.site_id);
      if (isNaN(siteId) || siteId <= 0 || !Number.isInteger(siteId)) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'site_id must be a valid positive integer.' },
          { status: 400 }
        );
      }

      const siteRows = await query(
        `SELECT s.id, s.party_id, s.site_address1, s.site_address_line2, s.place, s.state, s.pincode
         FROM \`site\` s
         INNER JOIN \`parties\` p ON s.party_id = p.id
         WHERE s.id = ? AND s.company_id = ? AND p.company_id = ?
         LIMIT 1`,
        [siteId, companyId, companyId]
      );

      if (!siteRows || siteRows.length === 0) {
        return NextResponse.json(
          { success: false, code: 'INVALID_SITE', message: 'The specified site_id does not exist or does not belong to your company.' },
          { status: 400 }
        );
      }

      if (siteRows[0].party_id !== finalPartyId) {
        return NextResponse.json(
          { success: false, code: 'INVALID_SITE', message: 'The specified site_id does not belong to the selected party.' },
          { status: 400 }
        );
      }

      finalSiteId = siteId;
    } else if (finalPartyId !== currentQ.party_id || !finalSiteId) {
      // If party changed or current quotation had no site_id, verify or resolve a site for the new party
      const siteCheck = finalSiteId
        ? await query(`SELECT id FROM \`site\` WHERE id = ? AND party_id = ? AND company_id = ? LIMIT 1`, [finalSiteId, finalPartyId, companyId])
        : [];

      if (!siteCheck || siteCheck.length === 0) {
        const partySites = await query(
          `SELECT s.id FROM \`site\` s
           INNER JOIN \`parties\` p ON s.party_id = p.id
           WHERE s.party_id = ? AND s.company_id = ? AND p.company_id = ?
           ORDER BY s.id ASC LIMIT 1`,
          [finalPartyId, companyId, companyId]
        );

        if (partySites && partySites.length > 0) {
          finalSiteId = partySites[0].id;
        } else {
          return NextResponse.json(
            { success: false, code: 'VALIDATION_ERROR', message: 'A valid site_id belonging to the selected party is required.' },
            { status: 400 }
          );
        }
      }
    }

    const customerAddress = body.customer_address !== undefined
      ? (body.customer_address ? String(body.customer_address).trim() : null)
      : currentQ.customer_address;

    const projectName = body.project_name !== undefined
      ? (body.project_name ? String(body.project_name).trim() : null)
      : currentQ.project_name;

    const siteAddress = body.site_address !== undefined
      ? (body.site_address ? String(body.site_address).trim() : null)
      : currentQ.site_address;

    const notes = body.notes !== undefined
      ? (body.notes ? String(body.notes).trim() : null)
      : currentQ.notes;

    const loadingCharge = body.loading_or_unloading_charge_at_godown !== undefined
      ? parseFloat(body.loading_or_unloading_charge_at_godown) || 0.00
      : parseFloat(currentQ.loading_or_unloading_charge_at_godown);

    const transportCharge = body.transport_taken_or_return !== undefined
      ? parseFloat(body.transport_taken_or_return) || 0.00
      : parseFloat(currentQ.transport_taken_or_return);

    const rawDeposit = body.total_deposite_amount !== undefined ? body.total_deposite_amount : body.total_deposit_amount;
    const depositAmount = rawDeposit !== undefined
      ? parseFloat(rawDeposit) || 0.00
      : parseFloat(currentQ.total_deposite_amount);

    const quotationDate = body.date ? toMySqlDateTime(body.date) : null;

    // Validate Items
    const rawItems = Array.isArray(body.items) ? body.items : null;
    if (rawItems !== null && rawItems.length === 0) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'At least one quotation item is required.' },
        { status: 400 }
      );
    }

    let validatedItems = null;
    if (rawItems !== null) {
      const materialIds = [
        ...new Set(
          rawItems
            .map((item) => Number(item.material_id))
            .filter((id) => !isNaN(id) && id > 0)
        ),
      ];

      if (materialIds.length === 0) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'Valid material selection is required for items.' },
          { status: 400 }
        );
      }

      const placeholders = materialIds.map(() => '?').join(',');
      const companyMaterials = await query(
        `SELECT id, material_name, per_day_rate, per_month_rate 
         FROM \`material\` 
         WHERE id IN (${placeholders}) AND company_id = ?`,
        [...materialIds, companyId]
      );

      const materialMap = new Map();
      (companyMaterials || []).forEach((m) => {
        materialMap.set(m.id, m);
      });

      validatedItems = [];
      for (let i = 0; i < rawItems.length; i++) {
        const item = rawItems[i];
        const matId = Number(item.material_id);
        if (!matId || !materialMap.has(matId)) {
          return NextResponse.json(
            {
              success: false,
              code: 'INVALID_MATERIAL',
              message: `Item #${i + 1} has an invalid material or the material does not belong to your company.`,
            },
            { status: 400 }
          );
        }

        const qty = parseInt(item.qty, 10);
        if (isNaN(qty) || qty <= 0) {
          return NextResponse.json(
            { success: false, code: 'VALIDATION_ERROR', message: `Item #${i + 1} Quantity must be an integer greater than 0.` },
            { status: 400 }
          );
        }

        const rate = parseFloat(item.rate);
        if (isNaN(rate) || rate < 0) {
          return NextResponse.json(
            { success: false, code: 'VALIDATION_ERROR', message: `Item #${i + 1} Rate must be 0 or greater.` },
            { status: 400 }
          );
        }

        const days = parseInt(item.days, 10);
        if (isNaN(days) || days < 0) {
          return NextResponse.json(
            { success: false, code: 'VALIDATION_ERROR', message: `Item #${i + 1} Days must be a non-negative integer.` },
            { status: 400 }
          );
        }

        // Calculate Amount = qty × rate × days
        const amount = item.amount !== undefined && !isNaN(parseFloat(item.amount))
          ? parseFloat(parseFloat(item.amount).toFixed(2))
          : parseFloat((qty * rate * days).toFixed(2));
        const remarks = item.remarks ? String(item.remarks).trim() : null;

        const rawItemId =
          item.id !== undefined && item.id !== null && String(item.id).trim() !== ''
            ? Number(item.id)
            : null;
        const parsedItemId =
          rawItemId && Number.isInteger(rawItemId) && rawItemId > 0 ? rawItemId : null;

        validatedItems.push({
          id: parsedItemId,
          material_id: matId,
          qty,
          rate,
          days,
          amount,
          remarks,
          material_name: materialMap.get(matId).material_name,
        });
      }
    }

    // Execute Update Transaction
    await withTransaction(async (conn) => {
      // 1. Update quotation master record
      let updateSql = `
        UPDATE \`quotation\`
        SET 
          customer_name = ?,
          customer_address = ?,
          project_name = ?,
          site_address = ?,
          loading_or_unloading_charge_at_godown = ?,
          transport_taken_or_return = ?,
          total_deposite_amount = ?,
          notes = ?,
          party_id = ?,
          site_id = ?${quotationDate ? ', date = ?' : ''}
        WHERE id = ? AND company_id = ?
      `;

      const updateParams = [
        finalCustomerName,
        customerAddress,
        projectName,
        siteAddress,
        loadingCharge,
        transportCharge,
        depositAmount,
        notes,
        finalPartyId,
        finalSiteId,
      ];
      if (quotationDate) updateParams.push(quotationDate);
      updateParams.push(quotationNumber, companyId);

      await conn.execute(updateSql, updateParams);

      // 2. If items were supplied, update existing rows in place, insert new ones, and delete removed ones
      if (validatedItems !== null) {
        const [oldItems] = await conn.execute(
          `SELECT id FROM \`quotation_items\` WHERE quotation_id = ? AND company_id = ?`,
          [quotationNumber, companyId]
        );
        const existingIds = new Set((oldItems || []).map((row) => Number(row.id)));
        const keptIds = new Set();

        for (const item of validatedItems) {
          if (item.id && existingIds.has(item.id) && !keptIds.has(item.id)) {
            await conn.execute(
              `UPDATE \`quotation_items\`
               SET material_id = ?, qty = ?, rate = ?, days = ?, amount = ?, remarks = ?
               WHERE id = ? AND quotation_id = ? AND company_id = ?`,
              [
                item.material_id,
                item.qty,
                item.rate,
                item.days,
                item.amount,
                item.remarks,
                item.id,
                quotationNumber,
                companyId,
              ]
            );
            keptIds.add(item.id);
          } else {
            await conn.execute(
              `INSERT INTO \`quotation_items\` 
                (quotation_id, material_id, company_id, qty, rate, days, amount, remarks)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                quotationNumber,
                item.material_id,
                companyId,
                item.qty,
                item.rate,
                item.days,
                item.amount,
                item.remarks,
              ]
            );
          }
        }

        const idsToDelete = [...existingIds].filter((id) => !keptIds.has(id));
        if (idsToDelete.length > 0) {
          const deletePlaceholders = idsToDelete.map(() => '?').join(',');
          await conn.execute(
            `DELETE FROM \`quotation_items\` WHERE id IN (${deletePlaceholders}) AND quotation_id = ? AND company_id = ?`,
            [...idsToDelete, quotationNumber, companyId]
          );
        }
      }

      await logAuditTrail({
        tableName: 'quotation',
        rowId: quotationNumber,
        action: 'Update',
        sessionUser,
        connection: conn,
      });
    });

    // Fetch updated quotation
    const [updatedQ] = await query(
      `SELECT * FROM \`quotation\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [quotationNumber, companyId]
    );

    const updatedItems = await query(
      `SELECT qi.*, m.material_name 
       FROM \`quotation_items\` qi
       JOIN \`material\` m ON m.id = qi.material_id AND m.company_id = qi.company_id
       WHERE qi.quotation_id = ? AND qi.company_id = ?
       ORDER BY qi.id ASC`,
      [quotationNumber, companyId]
    );

    return NextResponse.json({
      success: true,
      message: 'Quotation updated successfully.',
      quotation: {
        ...updatedQ,
        party_id: updatedQ.party_id,
        site_id: updatedQ.site_id,
        total_deposit_amount: updatedQ.total_deposite_amount,
        items: updatedItems || [],
      },
    });
  } catch (error) {
    console.error('PUT /api/quotations/[id] error:', error);
    if (error.code === 'ER_NO_REFERENCED_ROW_2' || error.errno === 1452) {
      return NextResponse.json(
        {
          success: false,
          code: 'FOREIGN_KEY_VIOLATION',
          message: 'Foreign key constraint failed. Please verify that the party_id and site_id exist in their respective tables.',
        },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to update quotation.' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/quotations/[id]
 * Deletes quotation and associated quotation items using a database transaction.
 */
export async function DELETE(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to delete quotation.' },
        { status: 401 }
      );
    }

    const permissionError = await requireActionPermission(sessionUser, 'delete');
    if (permissionError) return permissionError;

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const resolvedParams = await params;
    const quotationNumber = Number(resolvedParams.id);

    if (!quotationNumber || isNaN(quotationNumber)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid quotation number.' },
        { status: 400 }
      );
    }

    // Verify quotation exists and belongs to company
    const existing = await query(
      `SELECT id, customer_name FROM \`quotation\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [quotationNumber, companyId]
    );

    if (!existing || existing.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Quotation not found in your company.' },
        { status: 404 }
      );
    }

    // Delete in transaction
    await withTransaction(async (conn) => {
      // Explicitly delete items or let FK ON DELETE CASCADE handle it
      await conn.execute(
        `DELETE FROM \`quotation_items\` WHERE quotation_id = ? AND company_id = ?`,
        [quotationNumber, companyId]
      );

      await conn.execute(
        `DELETE FROM \`quotation\` WHERE id = ? AND company_id = ?`,
        [quotationNumber, companyId]
      );

      await logAuditTrail({
        tableName: 'quotation',
        rowId: quotationNumber,
        action: 'Delete',
        sessionUser,
        connection: conn,
      });
    });

    return NextResponse.json({
      success: true,
      message: `Quotation #${quotationNumber} deleted successfully.`,
      deletedId: quotationNumber,
    });
  } catch (error) {
    console.error('DELETE /api/quotations/[id] error:', error);
    if (error.code === 'ER_ROW_IS_REFERENCED_2' || error.errno === 1451) {
      return NextResponse.json(
        {
          success: false,
          code: 'FOREIGN_KEY_CONFLICT',
          message: 'Cannot delete quotation because it is referenced by other records (e.g. delivery challans).',
        },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to delete quotation.' },
      { status: 500 }
    );
  }
}

