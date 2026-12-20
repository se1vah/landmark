import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query } from '@/lib/db';
import { generateChallanPdf, generateReturnChallanPdf } from '@/lib/challanPdf';

/**
 * GET /api/challans/[id]/pdf
 * Generates and downloads the Delivery Challan (Taken) or Return Challan (Return) PDF.
 */
export async function GET(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to download challan PDF.' },
        { status: 401 }
      );
    }

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const resolvedParams = await params;
    const challanId = Number(resolvedParams.id);

    if (!challanId || isNaN(challanId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid challan ID.' },
        { status: 400 }
      );
    }

    // 1. Fetch Challan with site details
    const challanRows = await query(
      `SELECT c.*, s.site_address1, s.site_address_line2, s.place, s.state, s.pincode
       FROM \`challan\` c
       LEFT JOIN \`site\` s ON c.site_id = s.id AND s.company_id = c.company_id
       WHERE c.id = ? AND c.company_id = ?
       LIMIT 1`,
      [challanId, companyId]
    );

    if (!challanRows || challanRows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Challan not found in your company.' },
        { status: 404 }
      );
    }

    const challan = challanRows[0];
    const isReturn = challan.challan_type === 'Return';

    // 2. Fetch Challan Items
    const items = isReturn
      ? await query(
          `SELECT ri.*, m.material_name
           FROM \`return_items\` ri
           JOIN \`material\` m ON m.id = ri.material_id AND m.company_id = ri.company_id
           WHERE ri.challan_id = ? AND ri.company_id = ?
           ORDER BY ri.id ASC`,
          [String(challanId), companyId]
        )
      : await query(
          `SELECT ci.*, m.material_name
           FROM \`challan_items\` ci
           JOIN \`material\` m ON m.id = ci.material_id AND m.company_id = ci.company_id
           WHERE ci.challan_id = ? AND ci.company_id = ?
           ORDER BY ci.id ASC`,
          [challanId, companyId]
        );

    // 3. Fetch Company Details
    const companyRows = await query(
      `SELECT id, company_name, gstin, pan_number, address_line1, address_line2,
              city, district, state, pincode, phone, email, company_logo
       FROM \`company\`
       WHERE id = ?
       LIMIT 1`,
      [companyId]
    );

    const company = companyRows && companyRows.length > 0 ? companyRows[0] : {};

    // 4. Generate PDF buffer
    const pdfBuffer = isReturn
      ? await generateReturnChallanPdf(challan, items || [], company)
      : await generateChallanPdf(challan, items || [], company);

    const fileIdentifier =
      challan.challan_number !== null &&
      challan.challan_number !== undefined &&
      String(challan.challan_number).trim() !== ''
        ? challan.challan_number
        : challanId;
    const filename = isReturn
      ? `Return_Challan_${fileIdentifier}.pdf`
      : `Challan_${fileIdentifier}.pdf`;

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
    console.error('GET /api/challans/[id]/pdf error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to generate challan PDF.' },
      { status: 500 }
    );
  }
}
