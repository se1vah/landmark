import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query, withTransaction } from '@/lib/db';
import { validateGstinStateCode } from '@/lib/gstinStateCodes';
import { requireActionPermission } from '@/lib/permissions';
import { logAuditTrail } from '@/lib/auditTrail';

/**
 * GET /api/sites
 * Retrieves sites belonging to the currently logged-in company.
 * Supports filtering by party_id (e.g. ?party_id=123) and search queries.
 */
export async function GET(request) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to view sites.' },
        { status: 401 }
      );
    }

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const { searchParams } = new URL(request.url);
    const partyIdParam = searchParams.get('party_id')?.trim();
    const searchQuery = searchParams.get('search')?.trim() || '';

    let sql = `
      SELECT s.id,
             s.company_id,
             s.party_id,
             s.opening_balance,
             s.site_address1,
             s.site_address_line2,
             s.place,
             s.state,
             s.pincode,
             s.SGST_CGST,
             s.IGST,
             s.gst_rate,
             s.ship_to_gstin,
             s.notes,
             s.sez,
             p.party_name,
             p.mobile AS party_mobile,
             p.gst_number AS party_gst
      FROM \`site\` s
      INNER JOIN \`parties\` p ON s.party_id = p.id
      WHERE s.company_id = ? AND p.company_id = ?
    `;

    const params = [companyId, companyId];

    if (partyIdParam) {
      const partyId = Number(partyIdParam);
      if (partyId && !isNaN(partyId)) {
        sql += ` AND s.party_id = ?`;
        params.push(partyId);
      }
    }

    if (searchQuery) {
      sql += ` AND (
        s.site_address1 LIKE ? OR
        s.site_address_line2 LIKE ? OR
        s.place LIKE ? OR
        s.state LIKE ? OR
        s.pincode LIKE ? OR
        p.party_name LIKE ? OR
        s.ship_to_gstin LIKE ? OR
        s.notes LIKE ?
      )`;
      const pattern = `%${searchQuery}%`;
      params.push(
        pattern, pattern, pattern, pattern, pattern,
        pattern, pattern, pattern
      );
    }

    sql += ` ORDER BY s.id ASC`;

    const rawSites = await query(sql, params);
    const sites = (rawSites || []).map((s) => ({
      ...s,
      sez: Boolean(s.sez),
    }));

    const compRows = await query('SELECT state FROM `company` WHERE id = ? LIMIT 1', [companyId]);
    const companyState = compRows?.[0]?.state || '';

    return NextResponse.json({
      success: true,
      sites,
      company_state: companyState,
    });
  } catch (error) {
    console.error('GET /api/sites error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to retrieve sites.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/sites
 * Creates a new site associated with a party under the logged-in company.
 */
export async function POST(request) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to create a site.' },
        { status: 401 }
      );
    }

    const permissionError = await requireActionPermission(sessionUser, 'create');
    if (permissionError) return permissionError;

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const body = await request.json();

    const partyId = Number(body.party_id);
    if (!partyId || isNaN(partyId)) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'A valid Party must be selected.' },
        { status: 400 }
      );
    }

    // Verify party exists and belongs to this company
    const partyRows = await query(
      `SELECT id, party_name FROM \`parties\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [partyId, companyId]
    );

    if (!partyRows || partyRows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'INVALID_PARTY', message: 'Selected party does not exist in your company.' },
        { status: 400 }
      );
    }

    const compRows = await query('SELECT state FROM `company` WHERE id = ? LIMIT 1', [companyId]);
    const companyDbState = compRows?.[0]?.state ? String(compRows[0].state).trim() : '';

    const siteAddress1 = body.site_address1 ? String(body.site_address1).trim() : '';
    const siteAddress2 = body.site_address_line2 ? String(body.site_address_line2).trim() : null;
    const place = body.place ? String(body.place).trim() : null;
    const state = body.state ? String(body.state).trim() : companyDbState || null;
    const pincode = body.pincode ? String(body.pincode).trim() : null;

    let openingBalance = 0.00;
    if (body.opening_balance !== undefined && body.opening_balance !== null && body.opening_balance !== '') {
      const parsedBalance = parseFloat(body.opening_balance);
      if (isNaN(parsedBalance)) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'Opening balance must be a valid number.' },
          { status: 400 }
        );
      }
      openingBalance = parsedBalance;
    }

    // Tax handling: SGST_CGST and IGST (mutually exclusive)
    let sgstCgst = 0;
    let igst = 0;

    if (body.tax_type === 'sgst_cgst' || body.SGST_CGST === 1 || body.SGST_CGST === true) {
      sgstCgst = 1;
      igst = 0;
    } else if (body.tax_type === 'igst' || body.IGST === 1 || body.IGST === true) {
      sgstCgst = 0;
      igst = 1;
    }

    const isTaxApplicable = sgstCgst === 1 || igst === 1;

    let gstRate = null;
    let shipToGstin = null;
    let sez = 0;
    const notes = body.notes ? String(body.notes).trim() : null;

    if (isTaxApplicable) {
      // Validate dynamic tax applicability against company state
      const companyState = companyDbState.toLowerCase();
      const siteState = state ? String(state).trim().toLowerCase() : '';
      const isIntraState = siteState === companyState;

      if (isIntraState && igst === 1) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'IGST (Inter-state) cannot be selected when Site State matches Company State. Please select SGST + CGST.' },
          { status: 400 }
        );
      }
      if (!isIntraState && sgstCgst === 1) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'SGST + CGST (Intra-state) cannot be selected when Site State differs from Company State. Please select IGST.' },
          { status: 400 }
        );
      }

      if (body.gst_rate !== undefined && body.gst_rate !== null && body.gst_rate !== '') {
        const parsedGstRate = parseFloat(body.gst_rate);
        if (isNaN(parsedGstRate) || parsedGstRate < 0 || parsedGstRate > 100) {
          return NextResponse.json(
            { success: false, code: 'VALIDATION_ERROR', message: 'GST rate must be a valid percentage between 0 and 100.' },
            { status: 400 }
          );
        }
        gstRate = parsedGstRate;
      }

      if (body.ship_to_gstin) {
        shipToGstin = String(body.ship_to_gstin).trim().toUpperCase();
        if (shipToGstin.length > 15) {
          return NextResponse.json(
            { success: false, code: 'VALIDATION_ERROR', message: 'Ship to GSTIN cannot exceed 15 characters.' },
            { status: 400 }
          );
        }
        const gstinVal = validateGstinStateCode(shipToGstin, state);
        if (!gstinVal.isValid && gstinVal.error) {
          return NextResponse.json(
            { success: false, code: 'VALIDATION_ERROR', message: gstinVal.error },
            { status: 400 }
          );
        }
      }

      if (igst === 1) {
        sez = (body.sez === true || body.sez === 1 || body.sez === 'true' || body.sez === '1') ? 1 : 0;
      } else {
        sez = 0;
      }
    }

    // Validation
    if (!siteAddress1) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Site Address (Line 1) is required.' },
        { status: 400 }
      );
    }

    if (siteAddress1.length > 255) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Site Address cannot exceed 255 characters.' },
        { status: 400 }
      );
    }

    // Pincode validation: 6 digits if provided
    if (pincode) {
      if (!/^\d{6}$/.test(pincode)) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'Pincode must be exactly 6 digits.' },
          { status: 400 }
        );
      }
    }

    const newSiteId = await withTransaction(async (conn) => {
      const [insertResult] = await conn.execute(
        `INSERT INTO \`site\`
         (company_id, party_id, opening_balance, site_address1, site_address_line2,
          place, state, pincode, SGST_CGST, IGST, gst_rate, ship_to_gstin, notes, sez)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          companyId,
          partyId,
          openingBalance,
          siteAddress1,
          siteAddress2,
          place,
          state,
          pincode,
          sgstCgst,
          igst,
          gstRate,
          shipToGstin,
          notes,
          sez,
        ]
      );

      const insertedId = insertResult.insertId;
      await logAuditTrail({
        tableName: 'site',
        rowId: insertedId,
        action: 'Create',
        sessionUser,
        connection: conn,
      });

      return insertedId;
    });

    const [newSite] = await query(
      `SELECT s.*, p.party_name
       FROM \`site\` s
       INNER JOIN \`parties\` p ON s.party_id = p.id
       WHERE s.id = ? AND s.company_id = ? LIMIT 1`,
      [newSiteId, companyId]
    );

    return NextResponse.json(
      {
        success: true,
        message: 'Site created successfully.',
        site: {
          ...newSite,
          sez: Boolean(newSite?.sez),
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('POST /api/sites error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to create site.' },
      { status: 500 }
    );
  }
}
