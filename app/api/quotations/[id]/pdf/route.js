import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query } from '@/lib/db';
import { generateQuotationPdf } from '@/lib/quotationPdf';

/**
 * GET /api/quotations/[id]/pdf
 * Generates and downloads the Quotation PDF.
 */
export async function GET(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to download quotation PDF.' },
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

    // 1. Fetch Quotation
    const quotationRows = await query(
      `SELECT * FROM \`quotation\` WHERE quotation_number = ? AND company_id = ? LIMIT 1`,
      [quotationNumber, companyId]
    );

    if (!quotationRows || quotationRows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Quotation not found in your company.' },
        { status: 404 }
      );
    }

    const quotation = quotationRows[0];

    // 2. Fetch Quotation Items
    const items = await query(
      `SELECT qi.*, m.material_name, m.per_day_rate, m.per_month_rate
       FROM \`quotation_items\` qi
       JOIN \`material\` m ON m.id = qi.material_id AND m.company_id = qi.company_id
       WHERE qi.quotation_number = ? AND qi.company_id = ?
       ORDER BY qi.id ASC`,
      [quotationNumber, companyId]
    );

    // 3. Fetch Company Details
    const companyRows = await query(
      `SELECT id, company_name, gstin, pan_number, address_line1, address_line2, 
              city, district, state, pincode, phone, email, name_of_the_bank, 
              account_no, ifc_code, company_logo
       FROM \`company\` 
       WHERE id = ? 
       LIMIT 1`,
      [companyId]
    );

    const company = companyRows && companyRows.length > 0 ? companyRows[0] : {};

    // 4. Generate PDF buffer
    const pdfBuffer = await generateQuotationPdf(quotation, items || [], company);

    const filename = `Quotation_${quotationNumber}.pdf`;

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
    console.error('GET /api/quotations/[id]/pdf error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to generate quotation PDF.' },
      { status: 500 }
    );
  }
}

