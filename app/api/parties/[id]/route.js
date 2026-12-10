import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query, withTransaction } from '@/lib/db';
import { validateGstinStateCode } from '@/lib/gstinStateCodes';
import { requireActionPermission } from '@/lib/permissions';
import { logAuditEntries, logAuditTrail } from '@/lib/auditTrail';

/**
 * GET /api/parties/[id]
 * Retrieves single party details with sites count for the logged-in company.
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
    const partyId = Number(id);

    if (!partyId || isNaN(partyId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid party ID.' },
        { status: 400 }
      );
    }

    const rows = await query(
      `SELECT p.*,
              (SELECT COUNT(*) FROM \`site\` s WHERE s.party_id = p.id) AS sites_count
       FROM \`parties\` p
       WHERE p.id = ? AND p.company_id = ?
       LIMIT 1`,
      [partyId, companyId]
    );

    if (!rows || rows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Record not found.' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      party: rows[0],
      vendor: rows[0],
    });
  } catch (error) {
    console.error('GET /api/parties/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to retrieve record.' },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/parties/[id]
 * Updates party or vendor details for the logged-in company.
 */
export async function PUT(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to update a record.' },
        { status: 401 }
      );
    }

    const permissionError = await requireActionPermission(sessionUser, 'edit');
    if (permissionError) return permissionError;

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const { id } = await params;
    const partyId = Number(id);

    if (!partyId || isNaN(partyId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid ID.' },
        { status: 400 }
      );
    }

    // Check record exists and belongs to this company
    const existingRows = await query(
      `SELECT * FROM \`parties\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [partyId, companyId]
    );

    if (!existingRows || existingRows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Record not found in your company.' },
        { status: 404 }
      );
    }

    const body = await request.json();

    const rawType = body.type ? String(body.type).trim().toLowerCase() : '';
    let recordType = existingRows[0].type || 'Party';
    if (rawType === 'vendor') {
      recordType = 'Vendor';
    } else if (rawType === 'party') {
      recordType = 'Party';
    }

    const entityLabel = recordType === 'Vendor' ? 'Vendor' : 'Party';

    const rawName = body.party_name !== undefined ? body.party_name : (body.vendor_name !== undefined ? body.vendor_name : body.name);
    const partyName = rawName !== undefined ? String(rawName).trim() : existingRows[0].party_name;
    const mobile = body.mobile !== undefined ? (body.mobile ? String(body.mobile).trim() : null) : existingRows[0].mobile;
    const gstRegType = body.gst_registration_type !== undefined
      ? (body.gst_registration_type === 'Register' ? 'Register' : 'Unregistered')
      : existingRows[0].gst_registration_type;
    let gstNumber = body.gst_number !== undefined
      ? (body.gst_number ? String(body.gst_number).trim().toUpperCase() : null)
      : existingRows[0].gst_number;
    let panNumber = body.pan_number !== undefined
      ? (body.pan_number ? String(body.pan_number).trim().toUpperCase() : null)
      : existingRows[0].pan_number;
    const addressLine1 = body.address_line1 !== undefined
      ? (body.address_line1 ? String(body.address_line1).trim() : null)
      : existingRows[0].address_line1;
    const addressLine2 = body.address_line2 !== undefined
      ? (body.address_line2 ? String(body.address_line2).trim() : null)
      : existingRows[0].address_line2;
    const place = body.place !== undefined
      ? (body.place ? String(body.place).trim() : null)
      : existingRows[0].place;
    const state = body.state !== undefined
      ? (body.state ? String(body.state).trim() : null)
      : existingRows[0].state;
    const pincode = body.pincode !== undefined
      ? (body.pincode ? String(body.pincode).trim() : null)
      : existingRows[0].pincode;

    // Validation: Name is required
    if (!partyName) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: `${entityLabel} Name is required.` },
        { status: 400 }
      );
    }

    if (partyName.length > 100) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: `${entityLabel} Name cannot exceed 100 characters.` },
        { status: 400 }
      );
    }

    // Mobile validation: 10 digits if provided
    if (mobile) {
      if (!/^\d{10}$/.test(mobile)) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'Mobile number must be exactly 10 digits.' },
          { status: 400 }
        );
      }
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

    // GST & PAN validation
    if (gstRegType === 'Register') {
      if (!gstNumber) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: `GST Number is required for Registered ${entityLabel.toLowerCase()}s.` },
          { status: 400 }
        );
      }
      if (gstNumber.length > 15) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'GST Number cannot exceed 15 characters.' },
          { status: 400 }
        );
      }

      if (!panNumber) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: `PAN Number is required for Registered ${entityLabel.toLowerCase()}s.` },
          { status: 400 }
        );
      }
      if (!/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(panNumber)) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'Invalid PAN Number format (e.g., ABCDE1234F).' },
          { status: 400 }
        );
      }
    } else {
      if (!gstNumber) gstNumber = null;
      if (!panNumber) panNumber = null;
    }

    // Validate GSTIN State Code prefix matches selected state
    if (gstNumber) {
      const gstinVal = validateGstinStateCode(gstNumber, state);
      if (!gstinVal.isValid && gstinVal.error) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: gstinVal.error },
          { status: 400 }
        );
      }
    }

    // Check duplicate GST Number (excluding current record)
    if (gstNumber) {
      const existingGst = await query(
        `SELECT id, party_name, type FROM \`parties\` WHERE company_id = ? AND gst_number = ? AND id != ? LIMIT 1`,
        [companyId, gstNumber, partyId]
      );
      if (existingGst && existingGst.length > 0) {
        const foundType = existingGst[0].type || 'record';
        return NextResponse.json(
          { success: false, code: 'DUPLICATE_GST', message: `Another ${foundType.toLowerCase()} with this GST Number already exists.` },
          { status: 409 }
        );
      }
    }

    // Check duplicate PAN Number (excluding current record)
    if (panNumber) {
      const existingPan = await query(
        `SELECT id, party_name, type FROM \`parties\` WHERE company_id = ? AND pan_number = ? AND id != ? LIMIT 1`,
        [companyId, panNumber, partyId]
      );
      if (existingPan && existingPan.length > 0) {
        const foundType = existingPan[0].type || 'record';
        return NextResponse.json(
          { success: false, code: 'DUPLICATE_PAN', message: `Another ${foundType.toLowerCase()} with this PAN Number already exists.` },
          { status: 409 }
        );
      }
    }

    await withTransaction(async (conn) => {
      await conn.execute(
        `UPDATE \`parties\`
         SET party_name = ?,
             type = ?,
             mobile = ?,
             gst_registration_type = ?,
             gst_number = ?,
             pan_number = ?,
             address_line1 = ?,
             address_line2 = ?,
             place = ?,
             state = ?,
             pincode = ?
         WHERE id = ? AND company_id = ?`,
        [
          partyName,
          recordType,
          mobile,
          gstRegType,
          gstNumber,
          panNumber,
          addressLine1,
          addressLine2,
          place,
          state,
          pincode,
          partyId,
          companyId,
        ]
      );

      await logAuditTrail({
        tableName: 'parties',
        rowId: partyId,
        action: 'Update',
        sessionUser,
        connection: conn,
      });
    });

    const [updatedParty] = await query(
      `SELECT p.*,
              (SELECT COUNT(*) FROM \`site\` s WHERE s.party_id = p.id) AS sites_count
       FROM \`parties\` p
       WHERE p.id = ? LIMIT 1`,
      [partyId]
    );

    return NextResponse.json({
      success: true,
      message: `${entityLabel} updated successfully.`,
      party: updatedParty,
      vendor: updatedParty,
    });
  } catch (error) {
    console.error('PUT /api/parties/[id] error:', error);
    if (error.code === 'ER_DUP_ENTRY') {
      return NextResponse.json(
        { success: false, code: 'DUPLICATE_ENTRY', message: 'A record with matching GST or PAN already exists.' },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to update record.' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/parties/[id]
 * Deletes a party or vendor and cascades deletion to its associated sites.
 */
export async function DELETE(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to delete a record.' },
        { status: 401 }
      );
    }

    const permissionError = await requireActionPermission(sessionUser, 'delete');
    if (permissionError) return permissionError;

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const { id } = await params;
    const partyId = Number(id);

    if (!partyId || isNaN(partyId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid ID.' },
        { status: 400 }
      );
    }

    // Verify record exists and belongs to this company
    const rows = await query(
      `SELECT id, party_name, type FROM \`parties\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [partyId, companyId]
    );

    if (!rows || rows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Record not found in your company.' },
        { status: 404 }
      );
    }

    const entityLabel = rows[0].type === 'Vendor' ? 'Vendor' : 'Party';

    const sitesDeleted = await withTransaction(async (conn) => {
      // Capture associated sites removed by cascade before deleting the party
      const [siteRows] = await conn.execute(
        `SELECT id FROM \`site\` WHERE party_id = ? AND company_id = ?`,
        [partyId, companyId]
      );

      await conn.execute(
        `DELETE FROM \`parties\` WHERE id = ? AND company_id = ?`,
        [partyId, companyId]
      );

      const auditEntries = (siteRows || []).map((s) => ({
        tableName: 'site',
        rowId: s.id,
        action: 'Delete',
      }));
      auditEntries.push({
        tableName: 'parties',
        rowId: partyId,
        action: 'Delete',
      });

      await logAuditEntries(auditEntries, { sessionUser, connection: conn });

      return (siteRows || []).length;
    });

    return NextResponse.json({
      success: true,
      message: `${entityLabel} "${rows[0].party_name}" deleted successfully.${sitesDeleted > 0 ? ` (${sitesDeleted} associated site${sitesDeleted > 1 ? 's' : ''} removed)` : ''}`,
      deletedId: partyId,
      sitesDeleted,
    });
  } catch (error) {
    console.error('DELETE /api/parties/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to delete record.' },
      { status: 500 }
    );
  }
}
