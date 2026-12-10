import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { query, withTransaction } from '@/lib/db';
import { logAuditTrail } from '@/lib/auditTrail';

export async function POST(request) {
  try {
    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, code: 'INVALID_JSON', message: 'Invalid JSON request payload.' },
        { status: 400 }
      );
    }

    const {
      company_name,
      phone,
      email,
      password,
      confirmPassword,
      gstin,
      pan_number,
      address_line1,
      address_line2,
      city,
      district,
      state,
      pincode,
    } = body;

    // --- Validation: Required Fields ---
    if (!company_name || typeof company_name !== 'string' || !company_name.trim()) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Company name is required.' },
        { status: 400 }
      );
    }
    if (company_name.trim().length > 100) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Company name must not exceed 100 characters.' },
        { status: 400 }
      );
    }

    if (!phone || typeof phone !== 'string' || !phone.trim()) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Phone number is required.' },
        { status: 400 }
      );
    }
    const cleanPhone = phone.trim().replace(/\D/g, ''); // extract digits
    if (cleanPhone.length !== 10) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Phone number must be exactly 10 digits.' },
        { status: 400 }
      );
    }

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

    if (!password || typeof password !== 'string') {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Password is required.' },
        { status: 400 }
      );
    }
    if (password.length < 6) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Password must be at least 6 characters long.' },
        { status: 400 }
      );
    }

    if (password !== confirmPassword) {
      return NextResponse.json(
        { success: false, code: 'PASSWORD_MISMATCH', message: 'Password and Confirm Password do not match.' },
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
      // Optional checks when GSTIN is not provided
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

    // --- Check if Email already exists ---
    const existingEmailRows = await query(
      'SELECT id FROM company WHERE LOWER(email) = ? LIMIT 1',
      [cleanEmail]
    );
    if (existingEmailRows && existingEmailRows.length > 0) {
      return NextResponse.json(
        {
          success: false,
          code: 'EMAIL_ALREADY_EXISTS',
          message: 'An account with this email already exists. Please log in or use another email.',
        },
        { status: 409 }
      );
    }

    // --- Check if Phone already exists ---
    const existingPhoneRows = await query(
      'SELECT id FROM company WHERE phone = ? LIMIT 1',
      [cleanPhone]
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

    // --- Hash Password on Server ---
    const saltRounds = 10;
    const hashedPassword = await bcrypt.hash(password, saltRounds);

    // --- Insert into Company Table with Parameterized Query ---
    const insertSql = `
      INSERT INTO company (
        company_name,
        gstin,
        pan_number,
        address_line1,
        address_line2,
        city,
        district,
        state,
        pincode,
        phone,
        email,
        password,
        status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active')
    `;

    const insertParams = [
      company_name.trim(),
      cleanGstin,
      cleanPan,
      cleanAddress1,
      cleanAddress2,
      cleanCity,
      cleanDistrict,
      cleanState,
      cleanPincode,
      cleanPhone,
      cleanEmail,
      hashedPassword,
    ];

    const cleanCompanyName = company_name.trim();
    const companyId = await withTransaction(async (conn) => {
      const [result] = await conn.execute(insertSql, insertParams);
      const insertedId = result.insertId;

      await logAuditTrail({
        tableName: 'company',
        rowId: insertedId,
        action: 'Create',
        createdBy: cleanCompanyName,
        connection: conn,
      });

      return insertedId;
    });

    return NextResponse.json(
      {
        success: true,
        message: 'Company account created successfully! Please log in with your credentials.',
        companyId,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Create account API error:', error);
    return NextResponse.json(
      {
        success: false,
        code: 'SERVER_ERROR',
        message: 'Failed to create account due to a server error. Please try again later.',
      },
      { status: 500 }
    );
  }
}
