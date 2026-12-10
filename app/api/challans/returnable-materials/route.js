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

    // Accept site_id, party_id, or customer_name for returnable material calculation
    const rawSiteId = searchParams.get('site_id') || searchParams.get('company_id');
    const siteId = rawSiteId ? Number(rawSiteId) : null;
    const rawPartyId = searchParams.get('party_id');
    const partyId = rawPartyId ? Number(rawPartyId) : null;
    const customerName = searchParams.get('customer_name')?.trim() || '';
    const rawExcludeId = searchParams.get('exclude_challan_id') || searchParams.get('exclude_challan_no');
    const excludeChallanNo = rawExcludeId ? Number(rawExcludeId) : null;

    if ((!siteId || isNaN(siteId)) && (!partyId || isNaN(partyId)) && !customerName) {
      return NextResponse.json({
        success: true,
        site_id: null,
        materials: [],
      });
    }

    let takenSql = `
      SELECT 
        ci.material_id,
        m.material_name,
        COALESCE(SUM(ci.qty), 0) AS total_taken_qty
      FROM \`challan_items\` ci
      INNER JOIN \`challan\` c ON c.id = ci.challan_id AND c.company_id = ci.company_id
      INNER JOIN \`material\` m ON m.id = ci.material_id AND m.company_id = ci.company_id
      LEFT JOIN \`site\` s ON c.site_id = s.id AND s.company_id = c.company_id
      WHERE c.company_id = ? AND c.challan_type = 'Taken'
    `;
    const takenParams = [companyId];

    let returnSql = `
      SELECT 
        ri.material_id,
        COALESCE(SUM(ri.qty), 0) AS total_returned_qty,
        COALESCE(SUM(ri.scrap_qty), 0) AS total_scrap_qty
      FROM \`return_items\` ri
      INNER JOIN \`challan\` c ON c.id = ri.challan_id AND c.company_id = ri.company_id
      LEFT JOIN \`site\` s ON c.site_id = s.id AND s.company_id = c.company_id
      WHERE c.company_id = ? AND c.challan_type = 'Return'
    `;
    const returnParams = [companyId];

    if (siteId && !isNaN(siteId)) {
      takenSql += ` AND c.site_id = ?`;
      takenParams.push(siteId);
      returnSql += ` AND c.site_id = ?`;
      returnParams.push(siteId);
    } else if (partyId && !isNaN(partyId) && customerName) {
      takenSql += ` AND (s.party_id = ? OR LOWER(TRIM(c.customer_name)) = LOWER(TRIM(?)))`;
      takenParams.push(partyId, customerName);
      returnSql += ` AND (s.party_id = ? OR LOWER(TRIM(c.customer_name)) = LOWER(TRIM(?)))`;
      returnParams.push(partyId, customerName);
    } else if (partyId && !isNaN(partyId)) {
      takenSql += ` AND s.party_id = ?`;
      takenParams.push(partyId);
      returnSql += ` AND s.party_id = ?`;
      returnParams.push(partyId);
    } else {
      takenSql += ` AND LOWER(TRIM(c.customer_name)) = LOWER(TRIM(?))`;
      takenParams.push(customerName);
      returnSql += ` AND LOWER(TRIM(c.customer_name)) = LOWER(TRIM(?))`;
      returnParams.push(customerName);
    }

    takenSql += ` GROUP BY ci.material_id, m.material_name ORDER BY m.material_name ASC`;
    const takenRows = await query(takenSql, takenParams);

    if (excludeChallanNo && !isNaN(excludeChallanNo)) {
      returnSql += ` AND c.id != ?`;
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
