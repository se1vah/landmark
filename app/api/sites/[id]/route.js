import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query, withTransaction } from '@/lib/db';
import { validateGstinStateCode } from '@/lib/gstinStateCodes';
import { requireActionPermission } from '@/lib/permissions';
import { logAuditTrail } from '@/lib/auditTrail';

/**
 * GET /api/sites/[id]
 * Retrieves single site details for the logged-in company.
 */
export async function GET(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in.' },
        { status: 401 }
      );
    }

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const { id } = await params;
    const siteId = Number(id);

    if (!siteId || isNaN(siteId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid site ID.' },
        { status: 400 }
      );
    }

    const rows = await query(
      `SELECT s.*, p.party_name, p.company_id
       FROM \`site\` s
       INNER JOIN \`parties\` p ON s.party_id = p.id
       WHERE s.id = ? AND s.company_id = ? AND p.company_id = ?
       LIMIT 1`,
      [siteId, companyId, companyId]
    );

    if (!rows || rows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Site not found in your company.' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      site: {
        ...rows[0],
        sez: Boolean(rows[0].sez),
      },
    });
  } catch (error) {
    console.error('GET /api/sites/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to retrieve site.' },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/sites/[id]
 * Updates site details for the logged-in company.
 */
export async function PUT(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to update a site.' },
        { status: 401 }
      );
    }

    const permissionError = await requireActionPermission(sessionUser, 'edit');
    if (permissionError) return permissionError;

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const { id } = await params;
    const siteId = Number(id);

    if (!siteId || isNaN(siteId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid site ID.' },
        { status: 400 }
      );
    }

    // Verify site exists and belongs to a party under this company
    const existingRows = await query(
      `SELECT s.*, p.company_id, p.party_name
       FROM \`site\` s
       INNER JOIN \`parties\` p ON s.party_id = p.id
       WHERE s.id = ? AND s.company_id = ? AND p.company_id = ?
       LIMIT 1`,
      [siteId, companyId, companyId]
    );

    if (!existingRows || existingRows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Site not found in your company.' },
        { status: 404 }
      );
    }

    const currentSite = existingRows[0];
    const body = await request.json();

    const siteAddress1 = body.site_address1 !== undefined
      ? String(body.site_address1).trim()
      : currentSite.site_address1;
    const siteAddress2 = body.site_address_line2 !== undefined
      ? (body.site_address_line2 ? String(body.site_address_line2).trim() : null)
      : currentSite.site_address_line2;
    const place = body.place !== undefined
      ? (body.place ? String(body.place).trim() : null)
      : currentSite.place;
    const state = body.state !== undefined
      ? (body.state ? String(body.state).trim() : null)
      : currentSite.state;
    const pincode = body.pincode !== undefined
      ? (body.pincode ? String(body.pincode).trim() : null)
      : currentSite.pincode;

    let openingBalance = currentSite.opening_balance;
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

    // Tax handling
    let sgstCgst = currentSite.SGST_CGST;
    let igst = currentSite.IGST;

    if (body.tax_type !== undefined) {
      if (body.tax_type === 'sgst_cgst') {
        sgstCgst = 1;
        igst = 0;
      } else if (body.tax_type === 'igst') {
        sgstCgst = 0;
        igst = 1;
      } else {
        sgstCgst = 0;
        igst = 0;
      }
    } else {
      if (body.SGST_CGST !== undefined) sgstCgst = body.SGST_CGST ? 1 : 0;
      if (body.IGST !== undefined) igst = body.IGST ? 1 : 0;
      if (sgstCgst === 1 && igst === 1) {
        igst = 0; // enforce mutual exclusion
      }
    }

    const isTaxApplicable = sgstCgst === 1 || igst === 1;

    let gstRate = null;
    let shipToGstin = null;
    let sez = 0;
    let notes = body.notes !== undefined
      ? (body.notes ? String(body.notes).trim() : null)
      : currentSite.notes;

    if (isTaxApplicable) {
      // Validate dynamic tax applicability against company state
      const compRows = await query('SELECT state FROM `company` WHERE id = ? LIMIT 1', [companyId]);
      const companyState = compRows?.[0]?.state ? String(compRows[0].state).trim().toLowerCase() : '';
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
      } else if (body.gst_rate === null || body.gst_rate === '') {
        gstRate = null;
      } else {
        gstRate = currentSite.gst_rate !== null && currentSite.gst_rate !== undefined
          ? parseFloat(currentSite.gst_rate)
          : null;
      }

      if (body.ship_to_gstin !== undefined) {
        shipToGstin = body.ship_to_gstin ? String(body.ship_to_gstin).trim().toUpperCase() : null;
        if (shipToGstin && shipToGstin.length > 15) {
          return NextResponse.json(
            { success: false, code: 'VALIDATION_ERROR', message: 'Ship to GSTIN cannot exceed 15 characters.' },
            { status: 400 }
          );
        }
        if (shipToGstin) {
          const gstinVal = validateGstinStateCode(shipToGstin, state);
          if (!gstinVal.isValid && gstinVal.error) {
            return NextResponse.json(
              { success: false, code: 'VALIDATION_ERROR', message: gstinVal.error },
              { status: 400 }
            );
          }
        }
      } else {
        shipToGstin = currentSite.ship_to_gstin;
      }

      if (igst === 1) {
        if (body.sez !== undefined) {
          sez = (body.sez === true || body.sez === 1 || body.sez === 'true' || body.sez === '1') ? 1 : 0;
        } else {
          sez = currentSite.sez ? 1 : 0;
        }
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

    if (pincode) {
      if (!/^\d{6}$/.test(pincode)) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'Pincode must be exactly 6 digits.' },
          { status: 400 }
        );
      }
    }

    await withTransaction(async (conn) => {
      await conn.execute(
        `UPDATE \`site\`
         SET site_address1 = ?,
             site_address_line2 = ?,
             place = ?,
             state = ?,
             pincode = ?,
             opening_balance = ?,
             SGST_CGST = ?,
             IGST = ?,
             gst_rate = ?,
             ship_to_gstin = ?,
             notes = ?,
             sez = ?
         WHERE id = ? AND company_id = ?`,
        [
          siteAddress1,
          siteAddress2,
          place,
          state,
          pincode,
          openingBalance,
          sgstCgst,
          igst,
          gstRate,
          shipToGstin,
          notes,
          sez,
          siteId,
          companyId,
        ]
      );

      await logAuditTrail({
        tableName: 'site',
        rowId: siteId,
        action: 'Update',
        sessionUser,
        connection: conn,
      });
    });

    const [updatedSite] = await query(
      `SELECT s.*, p.party_name
       FROM \`site\` s
       INNER JOIN \`parties\` p ON s.party_id = p.id
       WHERE s.id = ? AND s.company_id = ? LIMIT 1`,
      [siteId, companyId]
    );

    return NextResponse.json({
      success: true,
      message: 'Site updated successfully.',
      site: {
        ...updatedSite,
        sez: Boolean(updatedSite?.sez),
      },
    });
  } catch (error) {
    console.error('PUT /api/sites/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to update site.' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/sites/[id]
 * Deletes a site for the logged-in company.
 */
export async function DELETE(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to delete a site.' },
        { status: 401 }
      );
    }

    const permissionError = await requireActionPermission(sessionUser, 'delete');
    if (permissionError) return permissionError;

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const { id } = await params;
    const siteId = Number(id);

    if (!siteId || isNaN(siteId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid site ID.' },
        { status: 400 }
      );
    }

    // Verify site belongs to a party of this company
    const rows = await query(
      `SELECT s.id, s.site_address1, p.party_name
       FROM \`site\` s
       INNER JOIN \`parties\` p ON s.party_id = p.id
       WHERE s.id = ? AND s.company_id = ? AND p.company_id = ?
       LIMIT 1`,
      [siteId, companyId, companyId]
    );

    if (!rows || rows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Site not found in your company.' },
        { status: 404 }
      );
    }

    await withTransaction(async (conn) => {
      await conn.execute(`DELETE FROM \`site\` WHERE id = ? AND company_id = ?`, [siteId, companyId]);
      await logAuditTrail({
        tableName: 'site',
        rowId: siteId,
        action: 'Delete',
        sessionUser,
        connection: conn,
      });
    });

    return NextResponse.json({
      success: true,
      message: `Site "${rows[0].site_address1}" deleted successfully.`,
      deletedId: siteId,
    });
  } catch (error) {
    console.error('DELETE /api/sites/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to delete site.' },
      { status: 500 }
    );
  }
}
