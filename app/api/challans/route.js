import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query, withTransaction } from '@/lib/db';
import { createPaymentRecord } from '@/lib/payments';
import { mapReturnItemRow, validateAndPrepareReturnItems } from '@/lib/returnItems';
import { toMySqlDateTime, getCurrentIstDateYmd } from '@/lib/dateTime';
import { parseOptionalChallanNumber, checkChallanNumberUnique } from '@/lib/challans';
import { requireActionPermission } from '@/lib/permissions';
import { logAuditTrail } from '@/lib/auditTrail';

/**
 * GET /api/challans
 * Fetches all challans belonging to the logged-in company.
 * Supports query parameters ?search=, ?site_id=, ?quotation_id=, and ?challan_type= (Taken | Return).
 */
export async function GET(request) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to view challans.' },
        { status: 401 }
      );
    }

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const { searchParams } = new URL(request.url);
    const searchQuery = searchParams.get('search')?.trim() || '';
    const siteIdParam = searchParams.get('site_id')?.trim();
    const quotationIdParam = (searchParams.get('quotation_id') || searchParams.get('quotation_number'))?.trim();
    const challanTypeParam = searchParams.get('challan_type')?.trim();
    const fromDateParam = searchParams.get('from_date')?.trim();
    const toDateParam = searchParams.get('to_date')?.trim();
    const includeItemsParam = searchParams.get('include_items')?.trim();
    const includeItems = includeItemsParam === '1' || includeItemsParam === 'true';

    let sql = `
      SELECT 
        c.id,
        c.company_id,
        c.challan_type,
        c.site_id,
        c.quotation_id,
        c.date_and_time,
        c.customer_name,
        c.customer_address,
        c.mobile_number,
        c.labour,
        c.oil_cleaning,
        c.vehicle_no,
        c.driver_name,
        c.challan_number,
        c.advance_payment,
        c.payment_id,
        s.site_address1,
        s.site_address_line2,
        s.place,
        s.state,
        s.pincode,
        p.party_name,
        pay.category AS payment_category,
        pay.amount AS payment_record_amount,
        (
          SELECT COUNT(*)
          FROM \`challan_items\` ci
          WHERE ci.challan_id = c.id AND ci.company_id = c.company_id
        ) + (
          SELECT COUNT(*)
          FROM \`return_items\` ri
          WHERE ri.challan_id = c.id AND ri.company_id = c.company_id
        ) AS items_count
      FROM \`challan\` c
      LEFT JOIN \`site\` s ON c.site_id = s.id AND s.company_id = c.company_id
      LEFT JOIN \`parties\` p ON s.party_id = p.id AND p.company_id = c.company_id
      LEFT JOIN \`payments\` pay ON c.payment_id = pay.id AND pay.company_id = c.company_id
      WHERE c.company_id = ?
    `;

    const params = [companyId];

    if (siteIdParam) {
      const siteId = Number(siteIdParam);
      if (siteId && !isNaN(siteId)) {
        sql += ` AND c.site_id = ?`;
        params.push(siteId);
      }
    }

    if (quotationIdParam) {
      const qId = Number(quotationIdParam);
      if (qId && !isNaN(qId)) {
        sql += ` AND c.quotation_id = ?`;
        params.push(qId);
      }
    }

    if (challanTypeParam) {
      if (challanTypeParam === 'Taken' || challanTypeParam === 'Return' || challanTypeParam === 'Rent Out') {
        const filterType = challanTypeParam === 'Return' ? 'Return' : 'Taken';
        sql += ` AND c.challan_type = ?`;
        params.push(filterType);
      }
    }

    if (fromDateParam && /^\d{4}-\d{2}-\d{2}$/.test(fromDateParam)) {
      sql += ` AND c.date_and_time IS NOT NULL AND DATE(c.date_and_time) >= ?`;
      params.push(fromDateParam);
    }

    if (toDateParam && /^\d{4}-\d{2}-\d{2}$/.test(toDateParam)) {
      sql += ` AND c.date_and_time IS NOT NULL AND DATE(c.date_and_time) <= ?`;
      params.push(toDateParam);
    }

    if (searchQuery) {
      sql += ` AND (
        CAST(c.id AS CHAR) LIKE ? OR
        CAST(COALESCE(c.challan_number, '') AS CHAR) LIKE ? OR
        c.customer_name LIKE ? OR
        c.vehicle_no LIKE ? OR
        c.driver_name LIKE ? OR
        p.party_name LIKE ? OR
        s.site_address1 LIKE ? OR
        s.place LIKE ?
      )`;
      const pattern = `%${searchQuery}%`;
      params.push(pattern, pattern, pattern, pattern, pattern, pattern, pattern, pattern);
    }

    sql += ` ORDER BY c.id ASC`;

    const rows = await query(sql, params);

    const challans = (rows || []).map((row) => ({
      ...row,
      challan_number:
        row.challan_number !== null && row.challan_number !== undefined && row.challan_number !== ''
          ? Number(row.challan_number)
          : null,
      challan_type: row.challan_type === 'Return' ? 'Return' : 'Taken',
      labour: Boolean(row.labour),
      oil_cleaning: Boolean(row.oil_cleaning),
      advance_payment: parseFloat(row.advance_payment) || 0,
      items_count: Number(row.items_count) || 0,
      site_display: `${row.party_name ? row.party_name + ' - ' : ''}${row.site_address1 || ''}${row.place ? ', ' + row.place : ''}`,
    }));

    if (includeItems && challans.length > 0) {
      const itemsByChallanNo = new Map();

      // Fetch Taken items from challan_items
      const takenChallanIds = challans
        .filter((c) => c.challan_type !== 'Return')
        .map((c) => c.id);
      if (takenChallanIds.length > 0) {
        const tPlaceholders = takenChallanIds.map(() => '?').join(',');
        const takenItemRows = await query(
          `SELECT ci.id, ci.challan_id, ci.material_id, ci.qty, ci.remarks, m.material_name
           FROM \`challan_items\` ci
           INNER JOIN \`material\` m ON m.id = ci.material_id AND m.company_id = ci.company_id
           WHERE ci.company_id = ? AND ci.challan_id IN (${tPlaceholders})
           ORDER BY ci.id ASC`,
          [companyId, ...takenChallanIds]
        );
        (takenItemRows || []).forEach((it) => {
          const key = String(it.challan_id);
          if (!itemsByChallanNo.has(key)) itemsByChallanNo.set(key, []);
          itemsByChallanNo.get(key).push({
            id: it.id,
            challan_id: it.challan_id,
            material_id: Number(it.material_id),
            material_name: it.material_name,
            qty: Number(it.qty) || 0,
            remarks: it.remarks || '',
          });
        });
      }

      // Fetch Return items from return_items
      const returnChallanIds = challans
        .filter((c) => c.challan_type === 'Return')
        .map((c) => String(c.id));
      if (returnChallanIds.length > 0) {
        const rPlaceholders = returnChallanIds.map(() => '?').join(',');
        const returnItemRows = await query(
          `SELECT ri.id, ri.challan_id, ri.material_id, ri.qty, ri.scrap_qty, COALESCE(ri.excess_qty, 0) AS excess_qty, ri.return_date, m.material_name
           FROM \`return_items\` ri
           INNER JOIN \`material\` m ON m.id = ri.material_id AND m.company_id = ri.company_id
           WHERE ri.company_id = ? AND ri.challan_id IN (${rPlaceholders})
           ORDER BY ri.id ASC`,
          [companyId, ...returnChallanIds]
        );
        (returnItemRows || []).forEach((it) => {
          const key = String(it.challan_id);
          if (!itemsByChallanNo.has(key)) itemsByChallanNo.set(key, []);
          itemsByChallanNo.get(key).push({
            id: it.id,
            challan_id: it.challan_id,
            material_id: Number(it.material_id),
            material_name: it.material_name,
            qty: Number(it.qty) || 0,
            scrap_qty: Number(it.scrap_qty) || 0,
            excess_qty: Number(it.excess_qty) || 0,
            return_date: it.return_date || null,
          });
        });
      }

      challans.forEach((c) => {
        c.items = itemsByChallanNo.get(String(c.id)) || [];
      });
    }

    return NextResponse.json({
      success: true,
      challans,
    });
  } catch (error) {
    console.error('GET /api/challans error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to retrieve challans.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/challans
 * Supports both 'Taken' and 'Return' challan workflows.
 */
export async function POST(request) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to create a challan.' },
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

    let challanType = 'Taken';
    if (body.challan_type !== undefined && body.challan_type !== null && body.challan_type !== '') {
      const rawType = String(body.challan_type).trim();
      if (rawType === 'Return') {
        challanType = 'Return';
      } else if (rawType === 'Taken' || rawType === 'Rent Out') {
        challanType = 'Taken';
      } else {
        return NextResponse.json(
          {
            success: false,
            code: 'VALIDATION_ERROR',
            message: 'Invalid challan_type. Allowed values are "Taken" and "Return".',
          },
          { status: 400 }
        );
      }
    }

    // 1. Validate Customer Name
    const customerName = body.customer_name ? String(body.customer_name).trim() : '';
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

    // 2. Validate Site (Required for Taken; optional/nullable for Return)
    let siteId = null;
    const hasSiteInput =
      body.site_id !== undefined && body.site_id !== null && String(body.site_id).trim() !== '';

    if (challanType === 'Taken') {
      const parsedSiteId = Number(body.site_id);
      if (!parsedSiteId || isNaN(parsedSiteId)) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'Site is required. Please select a valid site.' },
          { status: 400 }
        );
      }
      siteId = parsedSiteId;
    } else if (hasSiteInput) {
      const parsedSiteId = Number(body.site_id);
      if (parsedSiteId && !isNaN(parsedSiteId)) {
        siteId = parsedSiteId;
      }
    }

    if (siteId !== null) {
      // Verify Site belongs to company
      const siteCheck = await query(
        `SELECT s.id, p.party_name 
         FROM \`site\` s 
         INNER JOIN \`parties\` p ON s.party_id = p.id 
         WHERE s.id = ? AND s.company_id = ? AND p.company_id = ? 
         LIMIT 1`,
        [siteId, companyId, companyId]
      );

      if (!siteCheck || siteCheck.length === 0) {
        return NextResponse.json(
          { success: false, code: 'INVALID_SITE', message: 'Selected site does not exist or does not belong to your company.' },
          { status: 400 }
        );
      }
    }

    // 3. Validate Quotation ID (Optional, not applicable for Return)
    let quotationId = null;
    const rawQuotationId = body.quotation_id !== undefined ? body.quotation_id : body.quotation_number;
    if (challanType === 'Taken' && rawQuotationId !== undefined && rawQuotationId !== null && rawQuotationId !== '') {
      const qId = Number(rawQuotationId);
      if (isNaN(qId) || qId <= 0) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'Invalid quotation ID provided.' },
          { status: 400 }
        );
      }

      const qCheck = await query(
        `SELECT id FROM \`quotation\` WHERE id = ? AND company_id = ? LIMIT 1`,
        [qId, companyId]
      );
      if (!qCheck || qCheck.length === 0) {
        return NextResponse.json(
          { success: false, code: 'INVALID_QUOTATION', message: 'Selected quotation does not exist or does not belong to your company.' },
          { status: 400 }
        );
      }
      quotationId = qId;
    }

    // 4. Optional Fields
    const customerAddress = body.customer_address ? String(body.customer_address).trim() : null;
    const mobileNumber = body.mobile_number ? String(body.mobile_number).trim().slice(0, 15) : null;
    const vehicleNo = body.vehicle_no ? String(body.vehicle_no).trim().slice(0, 30) : null;
    const driverName = body.driver_name ? String(body.driver_name).trim().slice(0, 255) : null;

    const parsedChallanNumber = parseOptionalChallanNumber(body.challan_number);
    if (!parsedChallanNumber.valid) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: parsedChallanNumber.message },
        { status: 400 }
      );
    }
    const challanNumberVal = parsedChallanNumber.value;

    if (challanNumberVal !== null) {
      const isUnique = await checkChallanNumberUnique(query, challanNumberVal);
      if (!isUnique) {
        return NextResponse.json(
          {
            success: false,
            code: 'DUPLICATE_CHALLAN_NUMBER',
            message: `Challan Number ${challanNumberVal} already exists. Please enter a unique Challan Number.`,
          },
          { status: 409 }
        );
      }
    }

    const toBoolean = (val) => val === true || val === 1 || val === 'true' || val === '1';
    const labour = toBoolean(body.labour);
    const oilCleaning = toBoolean(body.oil_cleaning);
    const advancePayment = challanType === 'Return' ? 0.00 : (parseFloat(body.advance_payment) || 0.00);

    if (advancePayment < 0) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Advance payment amount cannot be negative.' },
        { status: 400 }
      );
    }

    const dateAndTime = body.date_and_time ? toMySqlDateTime(body.date_and_time) : null;

    // 5. Validate Material Items
    const rawItems = Array.isArray(body.items) ? body.items : [];
    const validatedItems = [];

    if (challanType === 'Taken') {
      if (rawItems.length === 0) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'At least one challan material item is required.' },
          { status: 400 }
        );
      }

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

        const remarks = item.remarks ? String(item.remarks).trim() : null;
        const issueDate = item.issue_date
          ? toMySqlDateTime(item.issue_date)
          : dateAndTime;

        validatedItems.push({
          material_id: matId,
          qty,
          remarks,
          issue_date: issueDate,
          material_name: materialMap.get(matId).material_name,
        });
      }
    } else {
      // challanType === 'Return'
      const validation = await validateAndPrepareReturnItems(query, {
        companyId,
        siteId,
        customerName,
        rawItems,
      });
      if (validation.error) {
        return NextResponse.json(
          { success: false, code: validation.error.code, message: validation.error.message },
          { status: validation.error.status }
        );
      }
      validatedItems.push(...validation.items);
    }

    // 6. Execute Single Database Transaction
    const resultChallanNo = await withTransaction(async (conn) => {
      let linkedPaymentId = null;

      // Automatic Payment Creation (only for Taken with advance_payment > 0)
      if (challanType === 'Taken' && advancePayment > 0) {
        const paymentRecord = await createPaymentRecord(
          {
            company_id: companyId,
            category: 'Received',
            amount: advancePayment,
          },
          conn
        );
        linkedPaymentId = paymentRecord.id;
      }

      // Insert Challan Master Record
      const insertChallanSql = `
        INSERT INTO \`challan\` (
          company_id, site_id, quotation_id, challan_type, customer_name, customer_address,
          mobile_number, labour, oil_cleaning, vehicle_no, driver_name, challan_number, advance_payment, payment_id,
          date_and_time
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;

      const challanParams = [
        companyId,
        siteId,
        quotationId,
        challanType,
        customerName,
        customerAddress,
        mobileNumber,
        labour ? 1 : 0,
        oilCleaning ? 1 : 0,
        vehicleNo,
        driverName,
        challanNumberVal,
        advancePayment,
        linkedPaymentId,
        dateAndTime || null,
      ];

      const [challanInsert] = await conn.execute(insertChallanSql, challanParams);
      const challanNo = challanInsert.insertId;

      if (challanType === 'Taken') {
        for (const it of validatedItems) {
          await conn.execute(
            `INSERT INTO \`challan_items\` (
              challan_id, company_id, material_id, qty, remarks, issue_date
            ) VALUES (?, ?, ?, ?, ?, ?)`,
            [
              challanNo,
              companyId,
              it.material_id,
              it.qty,
              it.remarks || null,
              it.issue_date || null,
            ]
          );
        }
      } else {
        // Return Challan -> Save into return_items
        const returnDate = dateAndTime ? dateAndTime.slice(0, 10) : getCurrentIstDateYmd();
        for (const it of validatedItems) {
          await conn.execute(
            `INSERT INTO \`return_items\` (
              challan_id, company_id, material_id, return_date, qty, scrap_qty, excess_qty
            ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
              String(challanNo),
              companyId,
              it.material_id,
              returnDate,
              it.qty,
              it.scrap_qty || 0,
              it.excess_qty || 0,
            ]
          );
        }
      }

      await logAuditTrail({
        tableName: 'challan',
        rowId: challanNo,
        action: 'Create',
        sessionUser,
        connection: conn,
      });

      return challanNo;
    });

    // Fetch newly created challan
    const [created] = await query(
      `SELECT c.*, s.site_address1, s.place, p.party_name, pay.category AS payment_category
       FROM \`challan\` c
       LEFT JOIN \`site\` s ON c.site_id = s.id AND s.company_id = c.company_id
       LEFT JOIN \`parties\` p ON s.party_id = p.id AND p.company_id = c.company_id
       LEFT JOIN \`payments\` pay ON c.payment_id = pay.id AND pay.company_id = c.company_id
       WHERE c.id = ? AND c.company_id = ? 
       LIMIT 1`,
      [resultChallanNo, companyId]
    );

    let createdItems = [];
    if (challanType === 'Return') {
      const returnRows = await query(
        `SELECT ri.*, m.material_name 
         FROM \`return_items\` ri
         JOIN \`material\` m ON m.id = ri.material_id AND m.company_id = ri.company_id
         WHERE ri.challan_id = ? AND ri.company_id = ?
         ORDER BY ri.id ASC`,
        [String(resultChallanNo), companyId]
      );
      createdItems = (returnRows || []).map(mapReturnItemRow);
    } else {
      const takenRows = await query(
        `SELECT ci.*, m.material_name 
         FROM \`challan_items\` ci
         JOIN \`material\` m ON m.id = ci.material_id AND m.company_id = ci.company_id
         WHERE ci.challan_id = ? AND ci.company_id = ?
         ORDER BY ci.id ASC`,
        [resultChallanNo, companyId]
      );
      createdItems = (takenRows || []).map((it) => ({
        id: it.id,
        challan_id: it.challan_id,
        material_id: it.material_id,
        material_name: it.material_name,
        qty: Number(it.qty) || 0,
        remarks: it.remarks || '',
        issue_date: toMySqlDateTime(it.issue_date),
      }));
    }

    return NextResponse.json(
      {
        success: true,
        message: `${challanType} Challan created successfully.`,
        challan: {
          ...created,
          challan_type: created.challan_type === 'Return' ? 'Return' : 'Taken',
          labour: Boolean(created.labour),
          oil_cleaning: Boolean(created.oil_cleaning),
          advance_payment: parseFloat(created.advance_payment) || 0,
          items: createdItems,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('POST /api/challans error:', error);
    if (error?.code === 'ER_DUP_ENTRY') {
      return NextResponse.json(
        {
          success: false,
          code: 'DUPLICATE_CHALLAN_NUMBER',
          message: 'This Challan Number already exists. Please enter a unique Challan Number.',
        },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: error.message || 'Failed to create challan.' },
      { status: 500 }
    );
  }
}
