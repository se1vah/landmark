import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query } from '@/lib/db';
import { formatInvoiceNo } from '@/lib/invoices';
import { generateInvoicePdf } from '@/lib/invoicePdf';

/**
 * GET /api/invoices/[id]/pdf
 * Generates and downloads an A4 Corporate Tax Invoice PDF.
 */
export async function GET(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to download invoice PDF.' },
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
        p.gst_number AS party_gst,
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
        s.ship_to_gstin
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
        m.material_name,
        DATE_FORMAT(ii.from_date, '%Y-%m-%d') AS from_date,
        DATE_FORMAT(ii.to_date, '%Y-%m-%d') AS to_date,
        ii.days,
        ii.qty,
        ii.rate,
        ii.amount
       FROM \`invoice_items\` ii
       INNER JOIN \`material\` m ON m.id = ii.material AND m.company_id = ii.company_id
       WHERE ii.invoice_id = ? AND ii.company_id = ?
       ORDER BY ii.id ASC`,
      [invoiceId, companyId]
    );

    const companyRows = await query(
      `SELECT id, company_name, gstin, pan_number, address_line1, address_line2,
              city, district, state, pincode, phone, email,
              name_of_the_bank, account_no, ifc_code, account_name,
              company_logo, qr_code, authorized_signature
       FROM \`company\`
       WHERE id = ?
       LIMIT 1`,
      [companyId]
    );

    const company = companyRows?.[0] || {};
    const pdfBuffer = await generateInvoicePdf(invoice, items || [], company);
    const filename = `Invoice_${formatInvoiceNo(invoiceId)}.pdf`;

    return new Response(pdfBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': String(pdfBuffer.length),
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
    });
  } catch (error) {
    console.error('GET /api/invoices/[id]/pdf error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to generate invoice PDF.' },
      { status: 500 }
    );
  }
}
