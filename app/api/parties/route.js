import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query, withTransaction } from '@/lib/db';
import { validateGstinStateCode } from '@/lib/gstinStateCodes';
import { requireActionPermission } from '@/lib/permissions';
import { logAuditTrail } from '@/lib/auditTrail';

/**
 * GET /api/parties
 * Retrieves parties belonging to the currently logged-in company.
 * Supports search filtering across party_name, mobile, place, state, gst_number, pan_number.
 * Also includes count of active sites per party.
 */
export async function GET(request) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to view parties.' },
        { status: 401 }
      );
    }

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const { searchParams } = new URL(request.url);
    const searchQuery = searchParams.get('search')?.trim() || '';
    const idParam = searchParams.get('id')?.trim();
    const typeParam = searchParams.get('type')?.trim();

    let filterType = 'Party';
    if (typeParam) {
      const lower = typeParam.toLowerCase();
      if (lower === 'vendor') {
        filterType = 'Vendor';
      } else if (lower === 'party') {
        filterType = 'Party';
      } else if (lower === 'all') {
        filterType = null;
      }
    }

    // If fetching single party via query param
    if (idParam) {
      const partyId = Number(idParam);
      if (!partyId || isNaN(partyId)) {
        return NextResponse.json(
          { success: false, code: 'INVALID_ID', message: 'Invalid ID.' },
          { status: 400 }
        );
      }

      let singleSql = `
        SELECT p.*,
                (SELECT COUNT(*) FROM \`site\` s WHERE s.party_id = p.id) AS sites_count
         FROM \`parties\` p
         WHERE p.id = ? AND p.company_id = ?
      `;
      const singleParams = [partyId, companyId];

      if (filterType) {
        singleSql += ` AND p.type = ?`;
        singleParams.push(filterType);
      }

      singleSql += ` LIMIT 1`;

      const rows = await query(singleSql, singleParams);

      if (!rows || rows.length === 0) {
        return NextResponse.json(
          { success: false, code: 'NOT_FOUND', message: `${filterType || 'Record'} not found.` },
          { status: 404 }
        );
      }

      return NextResponse.json({
        success: true,
        party: rows[0],
        vendor: rows[0],
      });
    }

    // If fetching single party via name query param
    const nameParam = searchParams.get('name')?.trim();
    if (nameParam) {
      let singleSql = `
        SELECT p.id, p.party_name, p.mobile, p.address_line1, p.address_line2, p.place, p.state, p.pincode
        FROM \`parties\` p
        WHERE TRIM(LOWER(p.party_name)) = TRIM(LOWER(?)) AND p.company_id = ?
        LIMIT 1
      `;
      const rows = await query(singleSql, [nameParam, companyId]);

      if (!rows || rows.length === 0) {
        return NextResponse.json(
          { success: false, code: 'NOT_FOUND', message: 'Party not found.' },
          { status: 404 }
        );
      }

      return NextResponse.json({
        success: true,
        party: rows[0],
      });
    }

    const fieldsParam = searchParams.get('fields')?.trim();
    if (fieldsParam === 'party_name') {
      let sql = `
        SELECT DISTINCT p.party_name
        FROM \`parties\` p
        WHERE p.company_id = ?
      `;
      const params = [companyId];

      if (filterType) {
        sql += ` AND p.type = ?`;
        params.push(filterType);
      }

      if (searchQuery) {
        sql += ` AND p.party_name LIKE ?`;
        params.push(`%${searchQuery}%`);
      }

      sql += ` AND p.party_name IS NOT NULL AND TRIM(p.party_name) != '' ORDER BY p.party_name ASC`;

      const rows = await query(sql, params);

      return NextResponse.json({
        success: true,
        parties: rows || [],
      });
    }

    let sql = `
      SELECT p.id,
             p.company_id,
             p.party_name,
             p.type,
             p.mobile,
             p.gst_registration_type,
             p.gst_number,
             p.pan_number,
             p.address_line1,
             p.address_line2,
             p.place,
             p.state,
             p.pincode,
             (SELECT COUNT(*) FROM \`site\` s WHERE s.party_id = p.id) AS sites_count
      FROM \`parties\` p
      WHERE p.company_id = ?
    `;

    const params = [companyId];

    if (filterType) {
      sql += ` AND p.type = ?`;
      params.push(filterType);
    }

    if (searchQuery) {
      sql += ` AND (
        p.party_name LIKE ? OR
        p.mobile LIKE ? OR
        p.place LIKE ? OR
        p.state LIKE ? OR
        p.gst_number LIKE ? OR
        p.pan_number LIKE ? OR
        p.pincode LIKE ?
      )`;
      const pattern = `%${searchQuery}%`;
      params.push(pattern, pattern, pattern, pattern, pattern, pattern, pattern);
    }

    sql += ` ORDER BY p.id ASC`;

    const parties = await query(sql, params);

    const compRows = await query('SELECT state FROM `company` WHERE id = ? LIMIT 1', [companyId]);
    const companyState = compRows?.[0]?.state ? String(compRows[0].state).trim() : '';

    return NextResponse.json({
      success: true,
      parties: parties || [],
      vendors: parties || [],
      company_state: companyState,
    });
  } catch (error) {
    console.error('GET /api/parties error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to retrieve records.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/parties
 * Creates a new party or vendor for the currently logged-in company.
 */
export async function POST(request) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to create a record.' },
        { status: 401 }
      );
    }

    const permissionError = await requireActionPermission(sessionUser, 'create');
    if (permissionError) return permissionError;

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const body = await request.json();

    const rawType = body.type ? String(body.type).trim().toLowerCase() : '';
    const recordType = rawType === 'vendor' ? 'Vendor' : 'Party';
    const entityLabel = recordType === 'Vendor' ? 'Vendor' : 'Party';

    const rawName = body.party_name !== undefined ? body.party_name : (body.vendor_name !== undefined ? body.vendor_name : body.name);
    const partyName = rawName ? String(rawName).trim() : '';
    const mobile = body.mobile ? String(body.mobile).trim() : null;
    const gstRegType = body.gst_registration_type === 'Register' ? 'Register' : 'Unregistered';
    let gstNumber = body.gst_number ? String(body.gst_number).trim().toUpperCase() : null;
    let panNumber = body.pan_number ? String(body.pan_number).trim().toUpperCase() : null;
    const addressLine1 = body.address_line1 ? String(body.address_line1).trim() : null;
    const addressLine2 = body.address_line2 ? String(body.address_line2).trim() : null;
    const compRows = await query('SELECT state FROM `company` WHERE id = ? LIMIT 1', [companyId]);
    const companyDbState = compRows?.[0]?.state ? String(compRows[0].state).trim() : null;

    const place = body.place ? String(body.place).trim() : null;
    const state = body.state ? String(body.state).trim() : companyDbState;
    const pincode = body.pincode ? String(body.pincode).trim() : null;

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
      // For Unregistered, normalize empty strings to null to satisfy unique constraints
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

    // Check duplicate GST Number in this company if provided
    if (gstNumber) {
      const existingGst = await query(
        `SELECT id, party_name, type FROM \`parties\` WHERE company_id = ? AND gst_number = ? LIMIT 1`,
        [companyId, gstNumber]
      );
      if (existingGst && existingGst.length > 0) {
        const foundType = existingGst[0].type || 'party';
        return NextResponse.json(
          { success: false, code: 'DUPLICATE_GST', message: `A ${foundType.toLowerCase()} with this GST Number already exists in your company.` },
          { status: 409 }
        );
      }
    }

    // Check duplicate PAN Number in this company if provided
    if (panNumber) {
      const existingPan = await query(
        `SELECT id, party_name, type FROM \`parties\` WHERE company_id = ? AND pan_number = ? LIMIT 1`,
        [companyId, panNumber]
      );
      if (existingPan && existingPan.length > 0) {
        const foundType = existingPan[0].type || 'party';
        return NextResponse.json(
          { success: false, code: 'DUPLICATE_PAN', message: `A ${foundType.toLowerCase()} with this PAN Number already exists in your company.` },
          { status: 409 }
        );
      }
    }

    const newPartyId = await withTransaction(async (conn) => {
      const [insertResult] = await conn.execute(
        `INSERT INTO \`parties\` 
         (company_id, party_name, type, mobile, gst_registration_type, gst_number, pan_number,
          address_line1, address_line2, place, state, pincode)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          companyId,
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
        ]
      );

      const insertedId = insertResult.insertId;
      await logAuditTrail({
        tableName: 'parties',
        rowId: insertedId,
        action: 'Create',
        sessionUser,
        connection: conn,
      });

      return insertedId;
    });

    const [newParty] = await query(
      `SELECT p.*, 0 AS sites_count FROM \`parties\` p WHERE p.id = ? LIMIT 1`,
      [newPartyId]
    );

    return NextResponse.json(
      {
        success: true,
        message: `${entityLabel} created successfully.`,
        party: newParty,
        vendor: newParty,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('POST /api/parties error:', error);
    if (error.code === 'ER_DUP_ENTRY') {
      return NextResponse.json(
        { success: false, code: 'DUPLICATE_ENTRY', message: 'A record with matching GST or PAN already exists.' },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to create record.' },
      { status: 500 }
    );
  }
}
