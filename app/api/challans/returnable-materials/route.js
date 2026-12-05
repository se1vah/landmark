import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query } from '@/lib/db';

/**
 * GET /api/challans/returnable-materials
 *
 * Query Parameters:
 *  - site_id or company_id: ID of the selected site
 *  - exclude_challan_no: (optional) challan_no to exclude when editing an existing Return Challan
 *
 * Returns material-wise:
 *  - material_id
 *  - material_name
 *  - total_taken_qty
 *  - total_returned_qty
 *  - balance_qty
 *  - total_scrap_qty
 *
 * Only returns materials where balance_qty > 0.
 */
export async function GET(request) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to access this resource.' },
        { status: 401 }
      );
    }

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const { searchParams } = new URL(request.url);

    // Accept site_id or company_id for site selection
    const rawSiteId = searchParams.get('site_id') || searchParams.get('company_id');
    const siteId = rawSiteId ? Number(rawSiteId) : null;
    const excludeChallanNo = searchParams.get('exclude_challan_no')
      ? Number(searchParams.get('exclude_challan_no'))
      : null;

    if (!siteId || isNaN(siteId)) {
      return NextResponse.json({
        success: true,
        site_id: null,
        materials: [],
      });
    }

    // 1. Fetch total taken quantity material-wise for this site
    const takenSql = `
      SELECT 
        ci.material_id,
        m.material_name,
        COALESCE(SUM(ci.qty), 0) AS total_taken_qty
      FROM \`challan_items\` ci
      INNER JOIN \`challan\` c ON c.challan_no = ci.challan_no AND c.company_id = ci.company_id
      INNER JOIN \`material\` m ON m.id = ci.material_id AND m.company_id = ci.company_id
      WHERE c.site_id = ? AND c.company_id = ? AND c.challan_type = 'Taken'
      GROUP BY ci.material_id, m.material_name
      ORDER BY m.material_name ASC
    `;
    const takenRows = await query(takenSql, [siteId, companyId]);

    // 2. Fetch total returned quantity & scrap quantity material-wise for this site from previous Return challans
    let returnSql = `
      SELECT 
        ri.material_id,
        COALESCE(SUM(ri.qty), 0) AS total_returned_qty,
        COALESCE(SUM(ri.scrap_qty), 0) AS total_scrap_qty
      FROM \`return_items\` ri
      INNER JOIN \`challan\` c ON c.challan_no = ri.challan_no AND c.company_id = ri.company_id
      WHERE c.site_id = ? AND c.company_id = ? AND c.challan_type = 'Return'
    `;
    const returnParams = [siteId, companyId];

    if (excludeChallanNo && !isNaN(excludeChallanNo)) {
      returnSql += ` AND c.challan_no != ?`;
      returnParams.push(excludeChallanNo);
    }

    returnSql += ` GROUP BY ri.material_id`;
    const returnRows = await query(returnSql, returnParams);

    // Map returns by material_id
    const returnMap = new Map();
    (returnRows || []).forEach((row) => {
      returnMap.set(Number(row.material_id), {
        total_returned_qty: Number(row.total_returned_qty) || 0,
        total_scrap_qty: Number(row.total_scrap_qty) || 0,
      });
    });

    // 3. Compute material balance and filter where balance_qty > 0
    const materials = [];
    (takenRows || []).forEach((row) => {
      const matId = Number(row.material_id);
      const totalTaken = Number(row.total_taken_qty) || 0;
      const prevReturnInfo = returnMap.get(matId) || { total_returned_qty: 0, total_scrap_qty: 0 };
      const totalReturned = prevReturnInfo.total_returned_qty;
      const totalScrap = prevReturnInfo.total_scrap_qty;
      const balance = Math.max(0, totalTaken - totalReturned);

      // Only display materials with an outstanding balance available for return
      if (balance > 0) {
        materials.push({
          material_id: matId,
          material_name: row.material_name,
          total_taken_qty: totalTaken,
          total_returned_qty: totalReturned,
          total_scrap_qty: totalScrap,
          balance_qty: balance,
        });
      }
    });

    return NextResponse.json({
      success: true,
      site_id: siteId,
      materials,
    });
  } catch (error) {
    console.error('GET /api/challans/returnable-materials error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to retrieve returnable materials.' },
      { status: 500 }
    );
  }
}
