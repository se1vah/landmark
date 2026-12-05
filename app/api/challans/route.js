import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query, withTransaction } from '@/lib/db';
import { createPaymentRecord } from '@/lib/payments';

/**
 * GET /api/challans
 * Fetches all challans belonging to the logged-in company.
 * Supports query parameters ?search=, ?site_id=, ?quotation_number=, and ?challan_type= (Taken | Return).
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
    const quotationNumberParam = searchParams.get('quotation_number')?.trim();
    const challanTypeParam = searchParams.get('challan_type')?.trim();
    const includeItemsParam = searchParams.get('include_items')?.trim();
    const includeItems = includeItemsParam === '1' || includeItemsParam === 'true';

    let sql = `
      SELECT 
        c.challan_no,
        c.company_id,
        c.challan_type,
        c.site_id,
        c.quotation_number,
        c.date_and_time,
        c.customer_name,
        c.customer_address,
        c.mobile_number,
        c.labour,
        c.oil_cleaning,
        c.vehicle_no,
        c.advance_payment,
        c.payment_id,
        c.created_at,
        c.updated_at,
        s.site_address1,
        s.site_address_line2,
        s.place,
        s.state,
        p.party_name,
        pay.category AS payment_category,
        pay.amount AS payment_record_amount,
        (
          SELECT COUNT(*)
          FROM \`challan_items\` ci
          WHERE ci.challan_no = c.challan_no AND ci.company_id = c.company_id
        ) + (
          SELECT COUNT(*)
          FROM \`return_items\` ri
          WHERE ri.challan_no = c.challan_no AND ri.company_id = c.company_id
        ) AS items_count
      FROM \`challan\` c
      INNER JOIN \`site\` s ON c.site_id = s.id AND s.company_id = c.company_id
      INNER JOIN \`parties\` p ON s.party_id = p.id AND p.company_id = c.company_id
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

    if (quotationNumberParam) {
      const qNum = Number(quotationNumberParam);
      if (qNum && !isNaN(qNum)) {
        sql += ` AND c.quotation_number = ?`;
        params.push(qNum);
      }
    }

    if (challanTypeParam) {
      if (challanTypeParam === 'Taken' || challanTypeParam === 'Return' || challanTypeParam === 'Rent Out') {
        const filterType = challanTypeParam === 'Return' ? 'Return' : 'Taken';
        sql += ` AND c.challan_type = ?`;
        params.push(filterType);
      }
    }

    if (searchQuery) {
      sql += ` AND (
        CAST(c.challan_no AS CHAR) LIKE ? OR
        c.customer_name LIKE ? OR
        c.vehicle_no LIKE ? OR
        p.party_name LIKE ? OR
        s.site_address1 LIKE ? OR
        s.place LIKE ?
      )`;
      const pattern = `%${searchQuery}%`;
      params.push(pattern, pattern, pattern, pattern, pattern, pattern);
    }

    sql += ` ORDER BY c.challan_no ASC`;

    const rows = await query(sql, params);

    const challans = (rows || []).map((row) => ({
      ...row,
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
      const takenChallanNos = challans
        .filter((c) => c.challan_type !== 'Return')
        .map((c) => c.challan_no);
      if (takenChallanNos.length > 0) {
        const tPlaceholders = takenChallanNos.map(() => '?').join(',');
        const takenItemRows = await query(
          `SELECT ci.id, ci.challan_no, ci.material_id, ci.qty, ci.remarks, m.material_name
           FROM \`challan_items\` ci
           INNER JOIN \`material\` m ON m.id = ci.material_id AND m.company_id = ci.company_id
           WHERE ci.company_id = ? AND ci.challan_no IN (${tPlaceholders})
           ORDER BY ci.id ASC`,
          [companyId, ...takenChallanNos]
        );
        (takenItemRows || []).forEach((it) => {
          const key = String(it.challan_no);
          if (!itemsByChallanNo.has(key)) itemsByChallanNo.set(key, []);
          itemsByChallanNo.get(key).push({
            id: it.id,
            challan_no: it.challan_no,
            material_id: Number(it.material_id),
            material_name: it.material_name,
            qty: Number(it.qty) || 0,
            remarks: it.remarks || '',
          });
        });
      }

      // Fetch Return items from return_items
      const returnChallanNos = challans
        .filter((c) => c.challan_type === 'Return')
        .map((c) => String(c.challan_no));
      if (returnChallanNos.length > 0) {
        const rPlaceholders = returnChallanNos.map(() => '?').join(',');
        const returnItemRows = await query(
          `SELECT ri.id, ri.challan_no, ri.material_id, ri.qty, ri.scrap_qty, ri.return_date, m.material_name
           FROM \`return_items\` ri
           INNER JOIN \`material\` m ON m.id = ri.material_id AND m.company_id = ri.company_id
           WHERE ri.company_id = ? AND ri.challan_no IN (${rPlaceholders})
           ORDER BY ri.id ASC`,
          [companyId, ...returnChallanNos]
        );
        (returnItemRows || []).forEach((it) => {
          const key = String(it.challan_no);
          if (!itemsByChallanNo.has(key)) itemsByChallanNo.set(key, []);
          itemsByChallanNo.get(key).push({
            id: it.id,
            challan_no: it.challan_no,
            material_id: Number(it.material_id),
            material_name: it.material_name,
            qty: Number(it.qty) || 0,
            scrap_qty: Number(it.scrap_qty) || 0,
            return_date: it.return_date || null,
          });
        });
      }

      challans.forEach((c) => {
        c.items = itemsByChallanNo.get(String(c.challan_no)) || [];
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

    // 2. Validate Site (Required)
    const siteId = Number(body.site_id);
    if (!siteId || isNaN(siteId)) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Site is required. Please select a valid site.' },
        { status: 400 }
      );
    }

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

    // 3. Validate Quotation Number (Optional, not applicable for Return)
    let quotationNumber = null;
    if (challanType === 'Taken' && body.quotation_number !== undefined && body.quotation_number !== null && body.quotation_number !== '') {
      const qNum = Number(body.quotation_number);
      if (isNaN(qNum) || qNum <= 0) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'Invalid quotation number provided.' },
          { status: 400 }
        );
      }

      const qCheck = await query(
        `SELECT quotation_number FROM \`quotation\` WHERE quotation_number = ? AND company_id = ? LIMIT 1`,
        [qNum, companyId]
      );
      if (!qCheck || qCheck.length === 0) {
        return NextResponse.json(
          { success: false, code: 'INVALID_QUOTATION', message: 'Selected quotation does not exist or does not belong to your company.' },
          { status: 400 }
        );
      }
      quotationNumber = qNum;
    }

    // 4. Optional Fields
    const customerAddress = body.customer_address ? String(body.customer_address).trim() : null;
    const mobileNumber = body.mobile_number ? String(body.mobile_number).trim().slice(0, 15) : null;
    const vehicleNo = body.vehicle_no ? String(body.vehicle_no).trim().slice(0, 30) : null;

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

    let dateAndTime = null;
    if (body.date_and_time) {
      const parsedDate = new Date(body.date_and_time);
      if (!isNaN(parsedDate.getTime())) {
        dateAndTime = parsedDate.toISOString().slice(0, 19).replace('T', ' ');
      }
    }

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
        let issueDate = null;
        if (item.issue_date) {
          const parsed = new Date(item.issue_date);
          if (!isNaN(parsed.getTime())) {
            issueDate = parsed.toISOString().slice(0, 19).replace('T', ' ');
          }
        } else if (dateAndTime) {
          issueDate = dateAndTime;
        }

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
      // Filter only items with return_qty > 0 (or qty > 0)
      const returnCandidateItems = rawItems.filter((item) => {
        const rQty = parseInt(item.return_qty !== undefined ? item.return_qty : item.qty, 10);
        return !isNaN(rQty) && rQty > 0;
      });

      if (returnCandidateItems.length === 0) {
        return NextResponse.json(
          {
            success: false,
            code: 'VALIDATION_ERROR',
            message: 'At least one material item must have Return Qty greater than 0.',
          },
          { status: 400 }
        );
      }

      const materialIds = [
        ...new Set(
          returnCandidateItems
            .map((item) => Number(item.material_id))
            .filter((id) => !isNaN(id) && id > 0)
        ),
      ];

      const placeholders = materialIds.map(() => '?').join(',');
      const companyMaterials = await query(
        `SELECT id, material_name 
         FROM \`material\` 
         WHERE id IN (${placeholders}) AND company_id = ?`,
        [...materialIds, companyId]
      );

      const materialMap = new Map();
      (companyMaterials || []).forEach((m) => {
        materialMap.set(m.id, m);
      });

      // Calculate historical taken and returned balance for each material at this site
      const takenBalances = await query(
        `SELECT ci.material_id, COALESCE(SUM(ci.qty), 0) AS total_taken
         FROM \`challan_items\` ci
         INNER JOIN \`challan\` c ON c.challan_no = ci.challan_no AND c.company_id = ci.company_id
         WHERE c.site_id = ? AND c.company_id = ? AND c.challan_type = 'Taken' AND ci.material_id IN (${placeholders})
         GROUP BY ci.material_id`,
        [siteId, companyId, ...materialIds]
      );
      const takenMap = new Map();
      (takenBalances || []).forEach((row) => {
        takenMap.set(Number(row.material_id), Number(row.total_taken) || 0);
      });

      const returnBalances = await query(
        `SELECT ri.material_id, COALESCE(SUM(ri.qty), 0) AS total_returned
         FROM \`return_items\` ri
         INNER JOIN \`challan\` c ON c.challan_no = ri.challan_no AND c.company_id = ri.company_id
         WHERE c.site_id = ? AND c.company_id = ? AND c.challan_type = 'Return' AND ri.material_id IN (${placeholders})
         GROUP BY ri.material_id`,
        [siteId, companyId, ...materialIds]
      );
      const returnMap = new Map();
      (returnBalances || []).forEach((row) => {
        returnMap.set(Number(row.material_id), Number(row.total_returned) || 0);
      });

      for (let i = 0; i < returnCandidateItems.length; i++) {
        const item = returnCandidateItems[i];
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

        const materialName = materialMap.get(matId).material_name;
        const returnQty = parseInt(item.return_qty !== undefined ? item.return_qty : item.qty, 10);
        const scrapQty = parseInt(item.scrap_qty || 0, 10);

        if (isNaN(returnQty) || returnQty <= 0) {
          return NextResponse.json(
            {
              success: false,
              code: 'VALIDATION_ERROR',
              message: `Return quantity for "${materialName}" must be an integer greater than 0.`,
            },
            { status: 400 }
          );
        }

        if (isNaN(scrapQty) || scrapQty < 0) {
          return NextResponse.json(
            {
              success: false,
              code: 'VALIDATION_ERROR',
              message: `Scrap quantity for "${materialName}" cannot be negative.`,
            },
            { status: 400 }
          );
        }

        if (scrapQty > returnQty) {
          return NextResponse.json(
            {
              success: false,
              code: 'VALIDATION_ERROR',
              message: `Scrap quantity (${scrapQty}) cannot exceed return quantity (${returnQty}) for "${materialName}".`,
            },
            { status: 400 }
          );
        }

        const totalTaken = takenMap.get(matId) || 0;
        const totalReturned = returnMap.get(matId) || 0;
        const availableBalance = Math.max(0, totalTaken - totalReturned);

        if (returnQty > availableBalance) {
          return NextResponse.json(
            {
              success: false,
              code: 'VALIDATION_ERROR',
              message: `Return quantity (${returnQty}) cannot exceed available balance (${availableBalance}) for material "${materialName}".`,
            },
            { status: 400 }
          );
        }

        validatedItems.push({
          material_id: matId,
          qty: returnQty,
          scrap_qty: scrapQty,
          material_name: materialName,
        });
      }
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
          company_id, site_id, quotation_number, challan_type, customer_name, customer_address,
          mobile_number, labour, oil_cleaning, vehicle_no, advance_payment, payment_id,
          date_and_time
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;

      const challanParams = [
        companyId,
        siteId,
        quotationNumber,
        challanType,
        customerName,
        customerAddress,
        mobileNumber,
        labour ? 1 : 0,
        oilCleaning ? 1 : 0,
        vehicleNo,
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
              challan_no, company_id, material_id, qty, remarks, issue_date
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
        const returnDate = dateAndTime ? dateAndTime.slice(0, 10) : new Date().toISOString().slice(0, 10);
        for (const it of validatedItems) {
          await conn.execute(
            `INSERT INTO \`return_items\` (
              challan_no, company_id, material_id, return_date, qty, scrap_qty
            ) VALUES (?, ?, ?, ?, ?, ?)`,
            [
              String(challanNo),
              companyId,
              it.material_id,
              returnDate,
              it.qty,
              it.scrap_qty || 0,
            ]
          );
        }
      }

      return challanNo;
    });

    // Fetch newly created challan
    const [created] = await query(
      `SELECT c.*, s.site_address1, s.place, p.party_name, pay.category AS payment_category
       FROM \`challan\` c
       INNER JOIN \`site\` s ON c.site_id = s.id AND s.company_id = c.company_id
       INNER JOIN \`parties\` p ON s.party_id = p.id AND p.company_id = c.company_id
       LEFT JOIN \`payments\` pay ON c.payment_id = pay.id AND pay.company_id = c.company_id
       WHERE c.challan_no = ? AND c.company_id = ? 
       LIMIT 1`,
      [resultChallanNo, companyId]
    );

    let createdItems = [];
    if (challanType === 'Return') {
      const returnRows = await query(
        `SELECT ri.*, m.material_name 
         FROM \`return_items\` ri
         JOIN \`material\` m ON m.id = ri.material_id AND m.company_id = ri.company_id
         WHERE ri.challan_no = ? AND ri.company_id = ?
         ORDER BY ri.id ASC`,
        [String(resultChallanNo), companyId]
      );
      createdItems = (returnRows || []).map((it) => ({
        id: it.id,
        challan_no: it.challan_no,
        material_id: it.material_id,
        material_name: it.material_name,
        qty: Number(it.qty) || 0,
        return_qty: Number(it.qty) || 0,
        scrap_qty: Number(it.scrap_qty) || 0,
        return_date: it.return_date ? (it.return_date instanceof Date ? it.return_date.toISOString().slice(0, 10) : String(it.return_date).slice(0, 10)) : null,
        remarks: '',
      }));
    } else {
      const takenRows = await query(
        `SELECT ci.*, m.material_name 
         FROM \`challan_items\` ci
         JOIN \`material\` m ON m.id = ci.material_id AND m.company_id = ci.company_id
         WHERE ci.challan_no = ? AND ci.company_id = ?
         ORDER BY ci.id ASC`,
        [resultChallanNo, companyId]
      );
      createdItems = (takenRows || []).map((it) => ({
        id: it.id,
        challan_no: it.challan_no,
        material_id: it.material_id,
        material_name: it.material_name,
        qty: Number(it.qty) || 0,
        remarks: it.remarks || '',
        issue_date: it.issue_date ? (it.issue_date instanceof Date ? it.issue_date.toISOString() : String(it.issue_date)) : null,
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
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: error.message || 'Failed to create challan.' },
      { status: 500 }
    );
  }
}
