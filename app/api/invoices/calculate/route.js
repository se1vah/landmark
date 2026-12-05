import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query } from '@/lib/db';
import { calculateRentalItems, getTodayYmd, toYmdDate } from '@/lib/invoices';

/**
 * GET /api/invoices/calculate
 * Query params: ?site_id=<id>&from_date=YYYY-MM-DD&to_date=YYYY-MM-DD
 *
 * Computes site-wise and date-wise rental invoice line items from existing
 * `challan`, `challan_items`, `return_items`, and `material` tables using FIFO allocation.
 */
export async function GET(request) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to calculate invoice items.' },
        { status: 401 }
      );
    }

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const { searchParams } = new URL(request.url);

    const siteId = Number(searchParams.get('site_id'));
    if (!siteId || isNaN(siteId)) {
      return NextResponse.json({
        success: true,
        site_id: null,
        items: [],
      });
    }

    // Verify site belongs to logged-in company
    const siteRows = await query(
      `SELECT id, party_id, bill_type, gst_rate, SGST_CGST, IGST
       FROM \`site\`
       WHERE id = ? AND company_id = ?
       LIMIT 1`,
      [siteId, companyId]
    );
    if (!siteRows || siteRows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Selected site not found in your company.' },
        { status: 404 }
      );
    }

    // Fetch Taken lots chronologically using SQL DATE_FORMAT to preserve exact calendar dates
    const takenRows = await query(
      `SELECT
        ci.id,
        ci.challan_no,
        ci.material_id,
        ci.qty,
        m.material_name,
        m.per_day_rate,
        m.per_month_rate,
        DATE_FORMAT(COALESCE(ci.issue_date, c.date_and_time, c.created_at), '%Y-%m-%d') AS taken_date
       FROM \`challan_items\` ci
       INNER JOIN \`challan\` c ON c.challan_no = ci.challan_no AND c.company_id = ci.company_id
       INNER JOIN \`material\` m ON m.id = ci.material_id AND m.company_id = ci.company_id
       WHERE c.site_id = ? AND c.company_id = ? AND c.challan_type = 'Taken'
       ORDER BY taken_date ASC, c.challan_no ASC, ci.id ASC`,
      [siteId, companyId]
    );

    // Fetch Return entries chronologically
    const returnRows = await query(
      `SELECT
        ri.id,
        ri.challan_no,
        ri.material_id,
        ri.qty,
        DATE_FORMAT(ri.return_date, '%Y-%m-%d') AS return_date
       FROM \`return_items\` ri
       INNER JOIN \`challan\` c ON c.challan_no = ri.challan_no AND c.company_id = ri.company_id
       WHERE c.site_id = ? AND c.company_id = ? AND c.challan_type = 'Return'
       ORDER BY return_date ASC, ri.id ASC`,
      [siteId, companyId]
    );

    // Fetch all company materials to ensure up-to-date master rates
    const materialRows = await query(
      `SELECT id, material_name, per_day_rate, per_month_rate
       FROM \`material\`
       WHERE company_id = ?`,
      [companyId]
    );

    const materialsMap = new Map();
    (materialRows || []).forEach((m) => {
      materialsMap.set(Number(m.id), m);
    });

    const earliestTakenDate = takenRows && takenRows.length > 0 ? takenRows[0].taken_date : '';
    const rawFrom = toYmdDate(searchParams.get('from_date'));
    const rawTo = toYmdDate(searchParams.get('to_date'));

    const periodToDate = rawTo || getTodayYmd();
    const periodFromDate = rawFrom || earliestTakenDate || periodToDate;

    const items = calculateRentalItems({
      takenLots: takenRows || [],
      returnEntries: returnRows || [],
      materialsMap,
      periodFromDate,
      periodToDate,
    });

    return NextResponse.json({
      success: true,
      site_id: siteId,
      from_date: periodFromDate,
      to_date: periodToDate,
      earliest_taken_date: earliestTakenDate || null,
      taken_lots_count: (takenRows || []).length,
      return_entries_count: (returnRows || []).length,
      items,
    });
  } catch (error) {
    console.error('GET /api/invoices/calculate error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to calculate invoice items from challans.' },
      { status: 500 }
    );
  }
}
