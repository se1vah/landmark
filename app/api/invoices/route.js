import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query, withTransaction } from '@/lib/db';
import { formatInvoiceNo } from '@/lib/invoices';
import { validateInvoicePayload } from '@/lib/invoiceValidation';
import { requireActionPermission } from '@/lib/permissions';
import { logAuditTrail } from '@/lib/auditTrail';

/**
 * GET /api/invoices
 * Fetches all invoices for the logged-in company.
 */
export async function GET(request) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to view invoices.' },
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
        i.id,
        DATE_FORMAT(i.invoice_date, '%Y-%m-%d') AS invoice_date,
        DATE_FORMAT(i.from_date, '%Y-%m-%d') AS from_date,
        DATE_FORMAT(i.to_date, '%Y-%m-%d') AS to_date,
        i.party_id,
        i.site_id,
        i.company_id,
        i.taxable_amount,
        i.gst_value,
        i.total_gst_value,
        i.invoice_total,
        p.party_name,
        p.mobile AS party_mobile,
        p.gst_number AS party_gst,
        s.site_address1,
        s.site_address_line2,
        s.place AS site_place,
        s.state AS site_state,
        s.pincode AS site_pincode,
        s.SGST_CGST,
        s.IGST,
        s.gst_rate AS site_gst_rate,
        (
          SELECT COUNT(*)
          FROM \`invoice_items\` ii
          WHERE ii.invoice_id = i.id AND ii.company_id = i.company_id
        ) AS items_count
      FROM \`invoices\` i
      INNER JOIN \`parties\` p ON i.party_id = p.id AND p.company_id = i.company_id
      INNER JOIN \`site\` s ON i.site_id = s.id AND s.company_id = i.company_id
      WHERE i.company_id = ?
    `;

    const params = [companyId];

    if (partyIdParam) {
      const pId = Number(partyIdParam);
      if (pId && !isNaN(pId)) {
        sql += ` AND i.party_id = ?`;
        params.push(pId);
      }
    }

    if (siteIdParam) {
      const sId = Number(siteIdParam);
      if (sId && !isNaN(sId)) {
        sql += ` AND i.site_id = ?`;
        params.push(sId);
      }
    }

    if (searchQuery) {
      sql += ` AND (
        CAST(i.id AS CHAR) LIKE ? OR
        CONCAT('INV', LPAD(i.id, 4, '0')) LIKE ? OR
        p.party_name LIKE ? OR
        s.site_address1 LIKE ? OR
        s.place LIKE ?
      )`;
      const pattern = `%${searchQuery}%`;
      params.push(pattern, pattern, pattern, pattern, pattern);
    }

    sql += ` ORDER BY i.id DESC`;

    const rows = await query(sql, params);

    const invoices = (rows || []).map((row) => ({
      ...row,
      invoice_no: formatInvoiceNo(row.id),
      taxable_amount: parseFloat(row.taxable_amount) || 0,
      gst_value: parseFloat(row.gst_value) || 0,
      total_gst_value: parseFloat(row.total_gst_value) || 0,
      invoice_total: parseFloat(row.invoice_total) || 0,
      items_count: Number(row.items_count) || 0,
      site_display: [row.site_address1, row.site_place].filter(Boolean).join(', '),
    }));

    return NextResponse.json({
      success: true,
      invoices,
    });
  } catch (error) {
    console.error('GET /api/invoices error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to retrieve invoices.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/invoices
 * Creates a new invoice and its invoice_items inside a database transaction.
 */
export async function POST(request) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to create an invoice.' },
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

    const validation = await validateInvoicePayload(body, companyId);
    if (validation.error) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: validation.error },
        { status: validation.status || 400 }
      );
    }

    const payload = validation.data;

    const newInvoiceId = await withTransaction(async (conn) => {
      const [insertRes] = await conn.execute(
        `INSERT INTO \`invoices\`
          (invoice_date, from_date, to_date, party_id, site_id, company_id,
           taxable_amount, gst_value, total_gst_value, invoice_total)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          payload.invoice_date,
          payload.from_date,
          payload.to_date,
          payload.party_id,
          payload.site_id,
          companyId,
          payload.taxable_amount,
          payload.gst_value,
          payload.total_gst_value,
          payload.invoice_total,
        ]
      );

      const invoiceId = insertRes.insertId;

      for (const item of payload.items) {
        await conn.execute(
          `INSERT INTO \`invoice_items\`
            (material, from_date, to_date, days, qty, rate, amount, invoice_id, company_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            item.material,
            item.from_date,
            item.to_date,
            item.days,
            item.qty,
            item.rate,
            item.amount,
            invoiceId,
            companyId,
          ]
        );
      }

      await logAuditTrail({
        tableName: 'invoices',
        rowId: invoiceId,
        action: 'Create',
        sessionUser,
        connection: conn,
      });

      return invoiceId;
    });

    const [created] = await query(
      `SELECT
        i.id,
        DATE_FORMAT(i.invoice_date, '%Y-%m-%d') AS invoice_date,
        DATE_FORMAT(i.from_date, '%Y-%m-%d') AS from_date,
        DATE_FORMAT(i.to_date, '%Y-%m-%d') AS to_date,
        i.party_id, i.site_id, i.company_id,
        i.taxable_amount, i.gst_value, i.total_gst_value, i.invoice_total,
        p.party_name, s.site_address1, s.place AS site_place
       FROM \`invoices\` i
       INNER JOIN \`parties\` p ON i.party_id = p.id AND p.company_id = i.company_id
       INNER JOIN \`site\` s ON i.site_id = s.id AND s.company_id = i.company_id
       WHERE i.id = ? AND i.company_id = ?
       LIMIT 1`,
      [newInvoiceId, companyId]
    );

    const createdItems = await query(
      `SELECT
        ii.id, ii.material, ii.material AS material_id, m.material_name,
        DATE_FORMAT(ii.from_date, '%Y-%m-%d') AS from_date,
        DATE_FORMAT(ii.to_date, '%Y-%m-%d') AS to_date,
        ii.days, ii.qty, ii.rate, ii.amount, ii.invoice_id, ii.company_id
       FROM \`invoice_items\` ii
       INNER JOIN \`material\` m ON m.id = ii.material AND m.company_id = ii.company_id
       WHERE ii.invoice_id = ? AND ii.company_id = ?
       ORDER BY ii.id ASC`,
      [newInvoiceId, companyId]
    );

    return NextResponse.json(
      {
        success: true,
        message: `Invoice ${formatInvoiceNo(newInvoiceId)} created successfully.`,
        invoice: {
          ...created,
          invoice_no: formatInvoiceNo(newInvoiceId),
          taxable_amount: parseFloat(created?.taxable_amount) || 0,
          gst_value: parseFloat(created?.gst_value) || 0,
          total_gst_value: parseFloat(created?.total_gst_value) || 0,
          invoice_total: parseFloat(created?.invoice_total) || 0,
          items: createdItems || [],
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('POST /api/invoices error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: error.message || 'Failed to create invoice.' },
      { status: 500 }
    );
  }
}
