import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query, withTransaction } from '@/lib/db';
import { formatInvoiceNo } from '@/lib/invoices';
import { validateInvoicePayload } from '@/lib/invoiceValidation';
import { requireActionPermission } from '@/lib/permissions';
import { logAuditTrail } from '@/lib/auditTrail';

/**
 * GET /api/invoices/[id]
 * Retrieves full invoice details, party, site, company, and line items.
 */
export async function GET(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to view invoice.' },
        { status: 401 }
      );
    }

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const resolvedParams = await params;
    const invoiceId = Number(resolvedParams.id);

    if (!invoiceId || isNaN(invoiceId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid invoice ID.' },
        { status: 400 }
      );
    }

    const invoiceRows = await query(
      `SELECT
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
        p.gst_registration_type AS party_gst_type,
        p.gst_number AS party_gst,
        p.pan_number AS party_pan,
        p.address_line1 AS party_address1,
        p.address_line2 AS party_address2,
        p.place AS party_place,
        p.state AS party_state,
        p.pincode AS party_pincode,
        s.site_address1,
        s.site_address_line2,
        s.place AS site_place,
        s.state AS site_state,
        s.pincode AS site_pincode,
        s.SGST_CGST,
        s.IGST,
        s.gst_rate AS site_gst_rate,
        s.ship_to_gstin,
        s.sez
       FROM \`invoices\` i
       INNER JOIN \`parties\` p ON i.party_id = p.id AND p.company_id = i.company_id
       INNER JOIN \`site\` s ON i.site_id = s.id AND s.company_id = i.company_id
       WHERE i.id = ? AND i.company_id = ?
       LIMIT 1`,
      [invoiceId, companyId]
    );

    if (!invoiceRows || invoiceRows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Invoice not found in your company.' },
        { status: 404 }
      );
    }

    const invoice = invoiceRows[0];

    const items = await query(
      `SELECT
        ii.id,
        ii.material,
        ii.material AS material_id,
        m.material_name,
        m.per_day_rate,
        m.per_month_rate,
        DATE_FORMAT(ii.from_date, '%Y-%m-%d') AS from_date,
        DATE_FORMAT(ii.to_date, '%Y-%m-%d') AS to_date,
        ii.days,
        ii.qty,
        ii.rate,
        ii.amount,
        ii.invoice_id,
        ii.company_id
       FROM \`invoice_items\` ii
       INNER JOIN \`material\` m ON m.id = ii.material AND m.company_id = ii.company_id
       WHERE ii.invoice_id = ? AND ii.company_id = ?
       ORDER BY ii.id ASC`,
      [invoiceId, companyId]
    );

    const companyRows = await query(
      `SELECT id, company_name, gstin, pan_number, address_line1, address_line2,
              city, district, state, pincode, phone, email,
              name_of_the_bank, account_no, ifc_code, account_name, gst_value,
              company_logo, qr_code, authorized_signature
       FROM \`company\`
       WHERE id = ?
       LIMIT 1`,
      [companyId]
    );

    return NextResponse.json({
      success: true,
      invoice: {
        ...invoice,
        invoice_no: formatInvoiceNo(invoice.id),
        taxable_amount: parseFloat(invoice.taxable_amount) || 0,
        gst_value: parseFloat(invoice.gst_value) || 0,
        total_gst_value: parseFloat(invoice.total_gst_value) || 0,
        invoice_total: parseFloat(invoice.invoice_total) || 0,
        SGST_CGST: Boolean(invoice.SGST_CGST),
        IGST: Boolean(invoice.IGST),
        sez: Boolean(invoice.sez),
        items: (items || []).map((it) => ({
          ...it,
          days: Number(it.days) || 0,
          qty: Number(it.qty) || 0,
          rate: parseFloat(it.rate) || 0,
          amount: parseFloat(it.amount) || 0,
        })),
      },
      company: companyRows?.[0] || null,
    });
  } catch (error) {
    console.error('GET /api/invoices/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to retrieve invoice details.' },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/invoices/[id]
 * Updates an existing invoice and replaces its line items inside a transaction.
 */
export async function PUT(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to update invoice.' },
        { status: 401 }
      );
    }

    const permissionError = await requireActionPermission(sessionUser, 'edit');
    if (permissionError) return permissionError;

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const resolvedParams = await params;
    const invoiceId = Number(resolvedParams.id);

    if (!invoiceId || isNaN(invoiceId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid invoice ID.' },
        { status: 400 }
      );
    }

    const existing = await query(
      `SELECT id FROM \`invoices\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [invoiceId, companyId]
    );
    if (!existing || existing.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Invoice not found in your company.' },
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

    const validation = await validateInvoicePayload(body, companyId);
    if (validation.error) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: validation.error },
        { status: validation.status || 400 }
      );
    }

    const payload = validation.data;

    await withTransaction(async (conn) => {
      await conn.execute(
        `UPDATE \`invoices\`
         SET invoice_date = ?,
             from_date = ?,
             to_date = ?,
             party_id = ?,
             site_id = ?,
             taxable_amount = ?,
             gst_value = ?,
             total_gst_value = ?,
             invoice_total = ?
         WHERE id = ? AND company_id = ?`,
        [
          payload.invoice_date,
          payload.from_date,
          payload.to_date,
          payload.party_id,
          payload.site_id,
          payload.taxable_amount,
          payload.gst_value,
          payload.total_gst_value,
          payload.invoice_total,
          invoiceId,
          companyId,
        ]
      );

      await conn.execute(
        `DELETE FROM \`invoice_items\` WHERE invoice_id = ? AND company_id = ?`,
        [invoiceId, companyId]
      );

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
        action: 'Update',
        sessionUser,
        connection: conn,
      });
    });

    return NextResponse.json({
      success: true,
      message: `Invoice ${formatInvoiceNo(invoiceId)} updated successfully.`,
      invoice_id: invoiceId,
    });
  } catch (error) {
    console.error('PUT /api/invoices/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: error.message || 'Failed to update invoice.' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/invoices/[id]
 * Deletes an invoice and its items inside a database transaction.
 */
export async function DELETE(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to delete invoice.' },
        { status: 401 }
      );
    }

    const permissionError = await requireActionPermission(sessionUser, 'delete');
    if (permissionError) return permissionError;

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const resolvedParams = await params;
    const invoiceId = Number(resolvedParams.id);

    if (!invoiceId || isNaN(invoiceId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid invoice ID.' },
        { status: 400 }
      );
    }

    const existing = await query(
      `SELECT id FROM \`invoices\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [invoiceId, companyId]
    );
    if (!existing || existing.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Invoice not found in your company.' },
        { status: 404 }
      );
    }

    await withTransaction(async (conn) => {
      await conn.execute(
        `DELETE FROM \`invoice_items\` WHERE invoice_id = ? AND company_id = ?`,
        [invoiceId, companyId]
      );
      await conn.execute(
        `DELETE FROM \`invoices\` WHERE id = ? AND company_id = ?`,
        [invoiceId, companyId]
      );

      await logAuditTrail({
        tableName: 'invoices',
        rowId: invoiceId,
        action: 'Delete',
        sessionUser,
        connection: conn,
      });
    });

    return NextResponse.json({
      success: true,
      message: `Invoice ${formatInvoiceNo(invoiceId)} deleted successfully.`,
      deletedId: invoiceId,
    });
  } catch (error) {
    console.error('DELETE /api/invoices/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to delete invoice.' },
      { status: 500 }
    );
  }
}
