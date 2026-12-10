import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query, withTransaction } from '@/lib/db';
import { toMySqlDateTime } from '@/lib/dateTime';
import { calculateTaxableAmount } from '@/lib/quotations';
import { requireActionPermission } from '@/lib/permissions';
import { logAuditTrail } from '@/lib/auditTrail';

/**
 * GET /api/quotations
 * Fetches all quotations belonging to the currently logged-in company.
 * Supports query parameter ?search= to filter by quotation_number, customer_name, or project_name.
 */
export async function GET(request) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to view quotations.' },
        { status: 401 }
      );
    }

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const { searchParams } = new URL(request.url);
    const searchQuery = searchParams.get('search')?.trim() || '';
    const partyIdParam = searchParams.get('party_id')?.trim();
    const siteIdParam = searchParams.get('site_id')?.trim();

    let sql = `
      SELECT 
        q.id,
        q.party_id,
        q.site_id,
        q.date,
        q.customer_name,
        q.customer_address,
        q.project_name,
        q.site_address,
        q.loading_or_unloading_charge_at_godown,
        q.transport_taken_or_return,
        q.total_deposite_amount,
        q.notes,
        q.company_id,
        COALESCE(COUNT(qi.id), 0) AS items_count,
        COALESCE(SUM(qi.amount), 0) AS total_items_amount
      FROM \`quotation\` q
      LEFT JOIN \`quotation_items\` qi 
        ON qi.quotation_id = q.id AND qi.company_id = q.company_id
      WHERE q.company_id = ?
    `;

    const params = [companyId];

    if (partyIdParam) {
      const pId = Number(partyIdParam);
      if (pId && !isNaN(pId)) {
        sql += ` AND q.party_id = ?`;
        params.push(pId);
      }
    }

    if (siteIdParam) {
      const sId = Number(siteIdParam);
      if (sId && !isNaN(sId)) {
        sql += ` AND q.site_id = ?`;
        params.push(sId);
      }
    }

    if (searchQuery) {
      sql += ` AND (
        CAST(q.id AS CHAR) LIKE ? OR
        q.customer_name LIKE ? OR
        q.project_name LIKE ? OR
        q.site_address LIKE ? OR
        q.notes LIKE ?
      )`;
      const pattern = `%${searchQuery}%`;
      params.push(pattern, pattern, pattern, pattern, pattern);
    }

    sql += ` GROUP BY q.id ORDER BY q.id ASC`;

    const rows = await query(sql, params);

    // Provide total_deposit_amount alias and computed taxable_amount for consistency
    const quotations = (rows || []).map((row) => ({
      ...row,
      party_id: row.party_id,
      site_id: row.site_id,
      total_deposit_amount: row.total_deposite_amount,
      taxable_amount: calculateTaxableAmount(row),
    }));

    return NextResponse.json({
      success: true,
      quotations,
    });
  } catch (error) {
    console.error('GET /api/quotations error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to retrieve quotations.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/quotations
 * Creates a new quotation with multiple quotation items using a database transaction.
 */
export async function POST(request) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to create a quotation.' },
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

    // 1. Validate / Resolve party_id and customer_name
    let partyId = body.party_id !== undefined && body.party_id !== null && body.party_id !== '' 
      ? Number(body.party_id) 
      : null;

    let finalCustomerName = '';

    if (partyId !== null) {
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

      finalCustomerName = body.customer_name ? String(body.customer_name).trim() : partyRows[0].party_name;
    } else {
      const customerName = body.customer_name ? String(body.customer_name).trim() : '';
      if (!customerName) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'party_id (or Customer Name matching an existing party) is required.' },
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
      partyId = partyCheck[0].id;
      finalCustomerName = partyCheck[0].party_name;
    }

    // 2. Validate / Resolve site_id
    let siteId = body.site_id !== undefined && body.site_id !== null && body.site_id !== '' 
      ? Number(body.site_id) 
      : null;

    if (siteId !== null) {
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

      if (siteRows[0].party_id !== partyId) {
        return NextResponse.json(
          { success: false, code: 'INVALID_SITE', message: 'The specified site_id does not belong to the selected party.' },
          { status: 400 }
        );
      }
    } else {
      // If site_id was not explicitly passed, attempt to resolve via party_id
      const partySites = await query(
        `SELECT s.id, s.site_address1, s.site_address_line2, s.place, s.state, s.pincode
         FROM \`site\` s
         INNER JOIN \`parties\` p ON s.party_id = p.id
         WHERE s.party_id = ? AND s.company_id = ? AND p.company_id = ?
         ORDER BY s.id ASC`,
        [partyId, companyId, companyId]
      );

      if (partySites && partySites.length > 0) {
        const siteAddr = body.site_address ? String(body.site_address).trim().toLowerCase() : '';
        const matched = siteAddr
          ? partySites.find((s) => s.site_address1?.toLowerCase().includes(siteAddr) || siteAddr.includes(s.site_address1?.toLowerCase()))
          : null;
        siteId = matched ? matched.id : partySites[0].id;
      } else {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'site_id is required. The selected party has no registered sites in the site table.' },
          { status: 400 }
        );
      }
    }

    const customerAddress = body.customer_address ? String(body.customer_address).trim() : null;
    const projectName = body.project_name ? String(body.project_name).trim() : null;
    const siteAddress = body.site_address ? String(body.site_address).trim() : null;
    const notes = body.notes ? String(body.notes).trim() : null;

    const loadingCharge = parseFloat(body.loading_or_unloading_charge_at_godown) || 0.00;
    const transportCharge = parseFloat(body.transport_taken_or_return) || 0.00;
    const depositAmount = parseFloat(
      body.total_deposite_amount !== undefined ? body.total_deposite_amount : body.total_deposit_amount
    ) || 0.00;

    // Optional custom date or default to current date
    const quotationDate = body.date ? toMySqlDateTime(body.date) : null;

    // Validate Items
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'At least one quotation item is required.' },
        { status: 400 }
      );
    }

    // Ensure all materials exist and belong to the logged-in company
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

    // Validate each item
    const validatedItems = [];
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

      validatedItems.push({
        material_id: matId,
        qty,
        rate,
        days,
        amount,
        remarks,
        material_name: materialMap.get(matId).material_name,
      });
    }

    // Execute Database Transaction
    const result = await withTransaction(async (conn) => {
      // 1. Insert Quotation Record
      let insertQSql = `
        INSERT INTO \`quotation\` 
          (customer_name, customer_address, project_name, site_address, 
           loading_or_unloading_charge_at_godown, transport_taken_or_return, total_deposite_amount, 
           notes, company_id, party_id, site_id${quotationDate ? ', date' : ''})
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${quotationDate ? ', ?' : ''})
      `;
      const qParams = [
        finalCustomerName,
        customerAddress,
        projectName,
        siteAddress,
        loadingCharge,
        transportCharge,
        depositAmount,
        notes,
        companyId,
        partyId,
        siteId,
      ];
      if (quotationDate) qParams.push(quotationDate);

      const [quotationInsert] = await conn.execute(insertQSql, qParams);
      const quotationId = quotationInsert.insertId;

      // 2. Insert Quotation Items
      for (const item of validatedItems) {
        await conn.execute(
          `INSERT INTO \`quotation_items\` 
            (quotation_id, material_id, company_id, qty, rate, days, amount, remarks)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            quotationId,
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

      await logAuditTrail({
        tableName: 'quotation',
        rowId: quotationId,
        action: 'Create',
        sessionUser,
        connection: conn,
      });

      return quotationId;
    });

    // Fetch newly created quotation with full details
    const [createdQuotation] = await query(
      `SELECT * FROM \`quotation\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [result, companyId]
    );

    const createdItems = await query(
      `SELECT qi.*, m.material_name 
       FROM \`quotation_items\` qi
       JOIN \`material\` m ON m.id = qi.material_id AND m.company_id = qi.company_id
       WHERE qi.quotation_id = ? AND qi.company_id = ?
       ORDER BY qi.id ASC`,
      [result, companyId]
    );

    return NextResponse.json(
      {
        success: true,
        message: 'Quotation created successfully.',
        quotation: {
          ...createdQuotation,
          party_id: createdQuotation.party_id,
          site_id: createdQuotation.site_id,
          total_deposit_amount: createdQuotation.total_deposite_amount,
          items: createdItems || [],
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('POST /api/quotations error:', error);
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
      { success: false, code: 'SERVER_ERROR', message: 'Failed to create quotation.' },
      { status: 500 }
    );
  }
}

