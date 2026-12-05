import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query } from '@/lib/db';

/**
 * GET /api/challans/open-items
 * Retrieves open challan material items (status = 'Open') for a specific customer and site.
 * Used by Create Challan form in Return mode.
 */
export async function GET(request) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to view open challan items.' },
        { status: 401 }
      );
    }

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const { searchParams } = new URL(request.url);
    const customerNameParam = searchParams.get('customer_name')?.trim();
    const siteIdParam = searchParams.get('site_id')?.trim();
    const siteAddressParam = searchParams.get('site_address')?.trim();

    if (!customerNameParam) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'customer_name query parameter is required.' },
        { status: 400 }
      );
    }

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
        s.place
      FROM \`challan_items\` ci
      JOIN \`material\` m ON m.id = ci.material_id AND m.company_id = ci.company_id
      INNER JOIN \`challan\` c ON c.challan_no = ci.challan_no AND c.company_id = ci.company_id
      LEFT JOIN \`site\` s ON s.id = c.site_id AND s.company_id = ci.company_id
      WHERE ci.company_id = ?
        AND LOWER(TRIM(c.customer_name)) = LOWER(TRIM(?))
    `;
    const params = [companyId, customerNameParam];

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

    sql += ` ORDER BY ci.challan_no DESC, ci.id ASC`;

    const items = await query(sql, params);

    return NextResponse.json({
      success: true,
      items: (items || []).map((it) => {
        const rawQty = Number(it.qty) || 0;
        const issueDate = it.issue_date
          ? (it.issue_date instanceof Date ? it.issue_date.toISOString() : String(it.issue_date))
          : null;

        return {
          id: it.id,
          challan_no: it.challan_no,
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
          place: it.place,
        };
      }),
    });
  } catch (error) {
    console.error('GET /api/challans/open-items error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to retrieve open challan items.' },
      { status: 500 }
    );
  }
}
