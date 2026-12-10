import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { getCurrentCompany } from '@/lib/auth';
import { query, withTransaction } from '@/lib/db';
import { logAuditTrail } from '@/lib/auditTrail';

const COMPANY_PUBLIC_COLUMNS = `
  id, company_name, email, phone, status, gstin, pan_number,
  address_line1, address_line2, city, district, state, pincode,
  name_of_the_bank, account_no, ifc_code, account_name, gst_value,
  company_logo, qr_code, authorized_signature
`;

const MAX_IMAGE_DATA_URL_BYTES = 5 * 1024 * 1024; // 5 MB safety limit
const IMAGE_DATA_URL_REGEX = /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/i;

function validateAndNormalizeImage(rawValue, label, currentValue) {
  if (rawValue === undefined) {
    return { value: currentValue };
  }
  if (rawValue === null || String(rawValue).trim() === '') {
    return { value: null };
  }
  const str = String(rawValue).trim();
  if (!IMAGE_DATA_URL_REGEX.test(str)) {
    return {
      error: `${label} must be a valid PNG, JPG, JPEG, or WEBP Base64 Data URL.`,
    };
  }
  if (Buffer.byteLength(str, 'utf8') > MAX_IMAGE_DATA_URL_BYTES) {
    return {
      error: `${label} exceeds the maximum allowed size of 5 MB.`,
    };
  }
  return { value: str };
}

/**
 * GET /api/company
 * Retrieves company details including banking information by:
 * - ?email=<email> (used during company login flow)
 * - ?id=<company_id> (used during staff login flow after getting company_id)
 * - Or defaults to the currently authenticated company (via logged-in user's company_id)
 */
export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const emailParam = searchParams.get('email')?.trim().toLowerCase();
    const idParam = searchParams.get('id')?.trim();

    let targetCompany = null;

    if (emailParam) {
      const rows = await query(
        `SELECT ${COMPANY_PUBLIC_COLUMNS}
         FROM company 
         WHERE LOWER(email) = ? 
         LIMIT 1`,
        [emailParam]
      );
      if (rows && rows.length > 0) {
        targetCompany = rows[0];
      }
    } else if (idParam) {
      const companyId = Number(idParam);
      if (companyId && !isNaN(companyId)) {
        const rows = await query(
          `SELECT ${COMPANY_PUBLIC_COLUMNS}
           FROM company 
           WHERE id = ? 
           LIMIT 1`,
          [companyId]
        );
        if (rows && rows.length > 0) {
          targetCompany = rows[0];
        }
      }
    } else {
      const sessionUser = await getCurrentCompany();
      if (sessionUser) {
        const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
        const rows = await query(
          `SELECT ${COMPANY_PUBLIC_COLUMNS}
           FROM company 
           WHERE id = ? 
           LIMIT 1`,
          [companyId]
        );
        if (rows && rows.length > 0) {
          targetCompany = rows[0];
        }
      }
    }

    if (!targetCompany) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Company details not found.' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      company: targetCompany,
      company_name: targetCompany.company_name,
    });
  } catch (error) {
    console.error('GET /api/company error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to fetch company details.' },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/company
 * Updates profile/registration details and/or banking details for the authenticated company.
 * Preserves fields omitted from partial updates (e.g. banking-only updates from More Settings
 * or profile-only updates from Profile Settings).
 */
export async function PUT(request) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to update company details.' },
        { status: 401 }
      );
    }

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;

    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, code: 'INVALID_JSON', message: 'Invalid JSON request payload.' },
        { status: 400 }
      );
    }

    // Fetch existing company record scoped by companyId
    const currentRows = await query(
      `SELECT ${COMPANY_PUBLIC_COLUMNS} FROM company WHERE id = ? LIMIT 1`,
      [companyId]
    );
    if (!currentRows || currentRows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Company record not found.' },
        { status: 404 }
      );
    }
    const currentCompany = currentRows[0];

    const hasProfileFields =
      body.company_name !== undefined ||
      body.phone !== undefined ||
      body.email !== undefined ||
      body.gstin !== undefined ||
      body.pan_number !== undefined ||
      body.address_line1 !== undefined ||
      body.address_line2 !== undefined ||
      body.city !== undefined ||
      body.district !== undefined ||
      body.state !== undefined ||
      body.pincode !== undefined ||
      (body.password !== undefined && String(body.password).trim().length > 0);

    // --- Company Images Parsing & Validation (Preserve existing if omitted) ---
    const logoCheck = validateAndNormalizeImage(
      body.company_logo,
      'Company Logo',
      currentCompany.company_logo
    );
    if (logoCheck.error) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: logoCheck.error },
        { status: 400 }
      );
    }

    const qrCheck = validateAndNormalizeImage(
      body.qr_code,
      'QR Code',
      currentCompany.qr_code
    );
    if (qrCheck.error) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: qrCheck.error },
        { status: 400 }
      );
    }

    const sigCheck = validateAndNormalizeImage(
      body.authorized_signature,
      'Authorized Signature',
      currentCompany.authorized_signature
    );
    if (sigCheck.error) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: sigCheck.error },
        { status: 400 }
      );
    }

    const nextCompanyLogo = logoCheck.value;
    const nextQrCode = qrCheck.value;
    const nextAuthorizedSignature = sigCheck.value;

    // Non-company accounts cannot alter core company identity, password, or company logo
    if ((hasProfileFields || body.company_logo !== undefined) && sessionUser.type && sessionUser.type !== 'company') {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', message: 'Only company accounts can update company details.' },
        { status: 403 }
      );
    }

    // --- Banking Fields Parsing & Validation ---
    const parseBankingField = (val, maxLen, uppercase = false) => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      const trimmed = String(val).trim();
      if (!trimmed) return null;
      const normalized = uppercase ? trimmed.toUpperCase() : trimmed;
      return normalized.slice(0, maxLen);
    };

    const nextBankName =
      body.name_of_the_bank !== undefined
        ? parseBankingField(body.name_of_the_bank, 150)
        : currentCompany.name_of_the_bank;

    const nextAccountName =
      body.account_name !== undefined
        ? parseBankingField(body.account_name, 255)
        : currentCompany.account_name;

    const nextAccountNo =
      body.account_no !== undefined
        ? parseBankingField(body.account_no, 50)
        : currentCompany.account_no;

    const nextIfscCode =
      body.ifc_code !== undefined
        ? parseBankingField(body.ifc_code, 20, true)
        : currentCompany.ifc_code;

    if (body.name_of_the_bank !== undefined && body.name_of_the_bank && String(body.name_of_the_bank).trim().length > 150) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Bank name cannot exceed 150 characters.' },
        { status: 400 }
      );
    }
    if (body.account_name !== undefined && body.account_name && String(body.account_name).trim().length > 255) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Account Name cannot exceed 255 characters.' },
        { status: 400 }
      );
    }
    if (body.account_no !== undefined && body.account_no) {
      const rawAcc = String(body.account_no).trim();
      if (rawAcc.length > 50) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'Account Number cannot exceed 50 characters.' },
          { status: 400 }
        );
      }
      if (!/^[A-Za-z0-9-]+$/.test(rawAcc)) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'Account Number can only contain letters, numbers, and hyphens.' },
          { status: 400 }
        );
      }
    }
    if (body.ifc_code !== undefined && body.ifc_code) {
      const rawIfsc = String(body.ifc_code).trim().toUpperCase();
      if (rawIfsc.length > 20) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'IFSC Code cannot exceed 20 characters.' },
          { status: 400 }
        );
      }
      if (!/^[A-Z0-9]+$/.test(rawIfsc)) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'IFSC Code can only contain alphanumeric characters.' },
          { status: 400 }
        );
      }
    }
    // --- Banking / Settings Partial Update ---
    if (!hasProfileFields) {
      await withTransaction(async (conn) => {
        await conn.execute(
          `UPDATE company SET
            name_of_the_bank = ?,
            account_name = ?,
            account_no = ?,
            ifc_code = ?,
            company_logo = ?,
            qr_code = ?,
            authorized_signature = ?
           WHERE id = ?`,
          [
            nextBankName,
            nextAccountName,
            nextAccountNo,
            nextIfscCode,
            nextCompanyLogo,
            nextQrCode,
            nextAuthorizedSignature,
            companyId,
          ]
        );

        await logAuditTrail({
          tableName: 'company',
          rowId: companyId,
          action: 'Update',
          sessionUser,
          connection: conn,
        });
      });

      const updatedRows = await query(
        `SELECT ${COMPANY_PUBLIC_COLUMNS}
         FROM company
         WHERE id = ?
         LIMIT 1`,
        [companyId]
      );

      return NextResponse.json({
        success: true,
        message: 'Company settings updated successfully.',
        company: updatedRows && updatedRows.length > 0 ? updatedRows[0] : null,
      });
    }

    // --- Full Profile + Optional Banking Update ---
    const {
      company_name,
      phone,
      email,
      gstin,
      pan_number,
      address_line1,
      address_line2,
      city,
      district,
      state,
      pincode,
      password,
      confirmPassword,
    } = body;

    // --- Validation: Company Name ---
    if (!company_name || typeof company_name !== 'string' || !company_name.trim()) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Company name is required.' },
        { status: 400 }
      );
    }
    const cleanCompanyName = company_name.trim();
    if (cleanCompanyName.length > 100) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Company name must not exceed 100 characters.' },
        { status: 400 }
      );
    }

    // --- Validation: Phone Number (10 digits) ---
    if (!phone || typeof phone !== 'string' || !phone.trim()) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Phone number is required.' },
        { status: 400 }
      );
    }
    const cleanPhone = phone.trim().replace(/\D/g, '');
    if (cleanPhone.length !== 10) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Phone number must be exactly 10 digits.' },
        { status: 400 }
      );
    }

    // --- Validation: Email Address ---
    if (!email || typeof email !== 'string' || !email.trim()) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Email address is required.' },
        { status: 400 }
      );
    }
    const cleanEmail = email.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail) || cleanEmail.length > 150) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Please provide a valid email address (up to 150 characters).' },
        { status: 400 }
      );
    }

    // --- Validation: GSTIN and Dynamic Mandatory Fields ---
    const cleanGstin = gstin && typeof gstin === 'string' && gstin.trim() ? gstin.trim().toUpperCase() : null;
    const cleanPan = pan_number && typeof pan_number === 'string' && pan_number.trim() ? pan_number.trim().toUpperCase() : null;
    const cleanAddress1 = address_line1 && typeof address_line1 === 'string' && address_line1.trim() ? address_line1.trim().slice(0, 255) : null;
    const cleanAddress2 = address_line2 && typeof address_line2 === 'string' && address_line2.trim() ? address_line2.trim().slice(0, 255) : null;
    const cleanCity = city && typeof city === 'string' && city.trim() ? city.trim().slice(0, 100) : null;
    const cleanDistrict = district && typeof district === 'string' && district.trim() ? district.trim().slice(0, 100) : null;
    const cleanState = state && typeof state === 'string' && state.trim() ? state.trim().slice(0, 100) : null;
    const cleanPincode = pincode && typeof pincode === 'string' && pincode.trim() ? pincode.trim() : null;

    if (cleanGstin) {
      if (cleanGstin.length > 15) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'GSTIN must not exceed 15 characters.' },
          { status: 400 }
        );
      }
      if (!cleanPan) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'PAN Number is required when GSTIN is provided.' },
          { status: 400 }
        );
      }
      if (cleanPan.length > 10) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'PAN Number must not exceed 10 characters.' },
          { status: 400 }
        );
      }
      if (!cleanAddress1) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'Address Line 1 is required when GSTIN is provided.' },
          { status: 400 }
        );
      }
      if (!cleanAddress2) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'Address Line 2 is required when GSTIN is provided.' },
          { status: 400 }
        );
      }
      if (!cleanCity) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'City is required when GSTIN is provided.' },
          { status: 400 }
        );
      }
      if (!cleanDistrict) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'District is required when GSTIN is provided.' },
          { status: 400 }
        );
      }
      if (!cleanState) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'State is required when GSTIN is provided.' },
          { status: 400 }
        );
      }
      if (!cleanPincode) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'Pincode is required when GSTIN is provided.' },
          { status: 400 }
        );
      }
      if (!/^\d{6}$/.test(cleanPincode)) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'Pincode must be exactly 6 digits.' },
          { status: 400 }
        );
      }
    } else {
      if (cleanPan && cleanPan.length > 10) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'PAN Number must not exceed 10 characters.' },
          { status: 400 }
        );
      }
      if (cleanPincode && !/^\d{6}$/.test(cleanPincode)) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'Pincode must be exactly 6 digits.' },
          { status: 400 }
        );
      }
    }

    // --- Duplicate Email Check (for another company) ---
    const existingEmailRows = await query(
      'SELECT id FROM company WHERE LOWER(email) = ? AND id != ? LIMIT 1',
      [cleanEmail, companyId]
    );
    if (existingEmailRows && existingEmailRows.length > 0) {
      return NextResponse.json(
        {
          success: false,
          code: 'EMAIL_ALREADY_EXISTS',
          message: 'An account with this email already exists. Please choose a different email.',
        },
        { status: 409 }
      );
    }

    // --- Duplicate Phone Check (for another company) ---
    const existingPhoneRows = await query(
      'SELECT id FROM company WHERE phone = ? AND id != ? LIMIT 1',
      [cleanPhone, companyId]
    );
    if (existingPhoneRows && existingPhoneRows.length > 0) {
      return NextResponse.json(
        {
          success: false,
          code: 'PHONE_ALREADY_EXISTS',
          message: 'An account with this phone number already exists. Please use a different phone number.',
        },
        { status: 409 }
      );
    }

    // --- Optional Password Update ---
    let updateSql = '';
    let updateParams = [];

    if (password && typeof password === 'string' && password.trim().length > 0) {
      if (password.length < 6) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'New password must be at least 6 characters long.' },
          { status: 400 }
        );
      }
      if (confirmPassword && password !== confirmPassword) {
        return NextResponse.json(
          { success: false, code: 'PASSWORD_MISMATCH', message: 'Password and Confirm Password do not match.' },
          { status: 400 }
        );
      }

      const hashedPassword = await bcrypt.hash(password, 10);
      updateSql = `
        UPDATE company SET
          company_name = ?,
          phone = ?,
          email = ?,
          gstin = ?,
          pan_number = ?,
          address_line1 = ?,
          address_line2 = ?,
          city = ?,
          district = ?,
          state = ?,
          pincode = ?,
          name_of_the_bank = ?,
          account_name = ?,
          account_no = ?,
          ifc_code = ?,
          company_logo = ?,
          qr_code = ?,
          authorized_signature = ?,
          password = ?
        WHERE id = ?
      `;
      updateParams = [
        cleanCompanyName,
        cleanPhone,
        cleanEmail,
        cleanGstin,
        cleanPan,
        cleanAddress1,
        cleanAddress2,
        cleanCity,
        cleanDistrict,
        cleanState,
        cleanPincode,
        nextBankName,
        nextAccountName,
        nextAccountNo,
        nextIfscCode,
        nextCompanyLogo,
        nextQrCode,
        nextAuthorizedSignature,
        hashedPassword,
        companyId,
      ];
    } else {
      updateSql = `
        UPDATE company SET
          company_name = ?,
          phone = ?,
          email = ?,
          gstin = ?,
          pan_number = ?,
          address_line1 = ?,
          address_line2 = ?,
          city = ?,
          district = ?,
          state = ?,
          pincode = ?,
          name_of_the_bank = ?,
          account_name = ?,
          account_no = ?,
          ifc_code = ?,
          company_logo = ?,
          qr_code = ?,
          authorized_signature = ?
        WHERE id = ?
      `;
      updateParams = [
        cleanCompanyName,
        cleanPhone,
        cleanEmail,
        cleanGstin,
        cleanPan,
        cleanAddress1,
        cleanAddress2,
        cleanCity,
        cleanDistrict,
        cleanState,
        cleanPincode,
        nextBankName,
        nextAccountName,
        nextAccountNo,
        nextIfscCode,
        nextCompanyLogo,
        nextQrCode,
        nextAuthorizedSignature,
        companyId,
      ];
    }

    await withTransaction(async (conn) => {
      await conn.execute(updateSql, updateParams);
      await logAuditTrail({
        tableName: 'company',
        rowId: companyId,
        action: 'Update',
        sessionUser,
        connection: conn,
      });
    });

    const updatedRows = await query(
      `SELECT ${COMPANY_PUBLIC_COLUMNS}
       FROM company 
       WHERE id = ? 
       LIMIT 1`,
      [companyId]
    );

    const updatedCompany = updatedRows && updatedRows.length > 0 ? updatedRows[0] : null;

    return NextResponse.json({
      success: true,
      message: 'Company profile details updated successfully.',
      company: updatedCompany,
    });
  } catch (error) {
    console.error('PUT /api/company error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to update company details.' },
      { status: 500 }
    );
  }
}

export const PATCH = PUT;
