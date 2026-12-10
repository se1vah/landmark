import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query } from '@/lib/db';
import { toMySqlDateTime } from '@/lib/dateTime';
import { requireActionPermission } from '@/lib/permissions';

/**
 * GET /api/challan-items
 * Retrieves challan items belonging to the logged-in company.
 * Query parameter ?challan_id= (or legacy ?challan_no=) filters by specific challan.
 */
export async function GET(request) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to view challan items.' },
        { status: 401 }
      );
    }

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const { searchParams } = new URL(request.url);
    const challanIdParam = (searchParams.get('challan_id') || searchParams.get('challan_no'))?.trim();
    const statusParam = searchParams.get('status')?.trim();
    const customerNameParam = searchParams.get('customer_name')?.trim();
    const siteIdParam = searchParams.get('site_id')?.trim();
    const siteAddressParam = searchParams.get('site_address')?.trim();
    const challanTypeParam = searchParams.get('challan_type')?.trim();

    let sql = `
      SELECT 
        ci.*,
        m.material_name,
        m.per_day_rate,
        m.per_month_rate,
        c.challan_type,
        c.customer_name,
        c.site_id,
        c.date_and_time,
        s.site_address1,
        s.site_address_line2,
        s.place,
        s.state,
        s.pincode
      FROM \`challan_items\` ci
      JOIN \`material\` m ON m.id = ci.material_id AND m.company_id = ci.company_id
      LEFT JOIN \`challan\` c ON c.id = ci.challan_id AND c.company_id = ci.company_id
      LEFT JOIN \`site\` s ON s.id = c.site_id AND s.company_id = ci.company_id
      WHERE ci.company_id = ?
    `;
    const params = [companyId];

    if (challanIdParam) {
      const challanId = Number(challanIdParam);
      if (challanId && !isNaN(challanId)) {
        sql += ` AND ci.challan_id = ?`;
        params.push(challanId);
      }
    }

    if (customerNameParam) {
      sql += ` AND LOWER(TRIM(c.customer_name)) = LOWER(TRIM(?))`;
      params.push(customerNameParam);
    }

    if (siteIdParam) {
      const siteId = Number(siteIdParam);
      if (siteId && !isNaN(siteId)) {
        sql += ` AND c.site_id = ?`;
        params.push(siteId);
      }
    } else if (siteAddressParam) {
      sql += ` AND (
        s.site_address1 LIKE ? OR 
        s.place LIKE ? OR 
        CONCAT_WS(', ', s.site_address1, s.place) LIKE ?
      )`;
      const pattern = `%${siteAddressParam}%`;
      params.push(pattern, pattern, pattern);
    }

    if (challanTypeParam) {
      sql += ` AND c.challan_type = ?`;
      params.push(challanTypeParam);
    }

    sql += ` ORDER BY ci.id ASC`;

    const items = await query(sql, params);

    return NextResponse.json({
      success: true,
      items: (items || []).map((it) => {
        const rawQty = Number(it.qty) || 0;
        const issueDate = toMySqlDateTime(it.issue_date);

        return {
          id: it.id,
          challan_id: it.challan_id,
          company_id: it.company_id,
          material_id: it.material_id,
          material_name: it.material_name,
          qty: rawQty,
          remarks: it.remarks || '',
          issue_date: issueDate,
          challan_type: it.challan_type,
          customer_name: it.customer_name,
          site_id: it.site_id,
          site_address1: it.site_address1,
          site_address_line2: it.site_address_line2,
          place: it.place,
          state: it.state,
          pincode: it.pincode,
        };
      }),
    });
  } catch (error) {
    console.error('GET /api/challan-items error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to retrieve challan items.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/challan-items
 * Creates a single challan item.
 */
export async function POST(request) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to create challan item.' },
        { status: 401 }
      );
    }

    const permissionError = await requireActionPermission(sessionUser, 'create');
    if (permissionError) return permissionError;

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const body = await request.json();

    const challanId = Number(body.challan_id ?? body.challan_no);
    if (!challanId || isNaN(challanId)) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'A valid challan_id is required.' },
        { status: 400 }
      );
    }

    // Verify challan exists and belongs to company
    const challanRows = await query(
      `SELECT id FROM \`challan\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [challanId, companyId]
    );

    if (!challanRows || challanRows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Challan not found in your company.' },
        { status: 404 }
      );
    }

    const materialId = Number(body.material_id);
    if (!materialId || isNaN(materialId)) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'A valid material_id is required.' },
        { status: 400 }
      );
    }

    // Verify material exists and belongs to company
    const materialRows = await query(
      `SELECT id, material_name, per_day_rate FROM \`material\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [materialId, companyId]
    );

    if (!materialRows || materialRows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'INVALID_MATERIAL', message: 'Selected material does not exist in your company.' },
        { status: 400 }
      );
    }

    const qty = parseInt(body.qty, 10);
    if (isNaN(qty) || qty <= 0) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Quantity must be an integer greater than 0.' },
        { status: 400 }
      );
    }

    const remarks = body.remarks ? String(body.remarks).trim() : null;
    const issueDate = body.issue_date ? toMySqlDateTime(body.issue_date) : null;

    const insertResult = await query(
      `INSERT INTO \`challan_items\` 
        (challan_id, company_id, material_id, qty, remarks, issue_date)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [challanId, companyId, materialId, qty, remarks, issueDate]
    );

    const newItemId = insertResult.insertId;

    const [newItem] = await query(
      `SELECT ci.*, m.material_name 
       FROM \`challan_items\` ci
       JOIN \`material\` m ON m.id = ci.material_id AND m.company_id = ci.company_id
       WHERE ci.id = ? AND ci.company_id = ? LIMIT 1`,
      [newItemId, companyId]
    );

    return NextResponse.json(
      {
        success: true,
        message: 'Challan item created successfully.',
        item: {
          id: newItem.id,
          challan_id: newItem.challan_id,
          company_id: newItem.company_id,
          material_id: newItem.material_id,
          material_name: newItem.material_name,
          qty: Number(newItem.qty),
          remarks: newItem.remarks || '',
          issue_date: toMySqlDateTime(newItem.issue_date),
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('POST /api/challan-items error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to create challan item.' },
      { status: 500 }
    );
  }
}

