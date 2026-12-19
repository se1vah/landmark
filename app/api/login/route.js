import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { query } from '@/lib/db';
import { signSessionToken, getSessionCookieOptions } from '@/lib/auth';
import { buildPermissionState, toPermissionBool } from '@/lib/permissionUtils';
import { getCompanyStaffLogoutVersion } from '@/lib/staffLogoutEvents';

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

    const { email, password, type = 'company' } = body;

    // Validate inputs
    if (!email || typeof email !== 'string' || !email.trim()) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Email address is required.' },
        { status: 400 }
      );
    }

    if (!password || typeof password !== 'string') {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Password is required.' },
        { status: 400 }
      );
    }

    const cleanEmail = email.trim().toLowerCase();

    // ==========================================
    // 1. STAFF LOGIN FLOW
    // ==========================================
    if (type === 'staff') {
      const userRows = await query(
        `SELECT 
           u.id, 
           u.company_id, 
           u.name, 
           u.contact, 
           u.email, 
           u.password, 
           u.status, 
           u.user_role_type_id,
           u.create_access,
           u.edit_access,
           u.delete_access,
           c.company_name,
           c.status AS company_status,
           COALESCE(r.role_type_name, 'Staff') AS role_type_name
         FROM \`user\` u
         INNER JOIN \`company\` c ON u.company_id = c.id
         LEFT JOIN \`user_role_types\` r ON u.user_role_type_id = r.id
         WHERE LOWER(u.email) = ?
         LIMIT 1`,
        [cleanEmail]
      );

      if (!userRows || userRows.length === 0) {
        return NextResponse.json(
          {
            success: false,
            code: 'EMAIL_NOT_FOUND',
            message: 'Staff account not found. Please contact your company administrator.',
          },
          { status: 404 }
        );
      }

      const user = userRows[0];

      // Verify submitted password against stored bcrypt hash
      const isPasswordValid = await bcrypt.compare(password, user.password);
      if (!isPasswordValid) {
        return NextResponse.json(
          {
            success: false,
            code: 'WRONG_PASSWORD',
            message: 'Wrong password',
          },
          { status: 401 }
        );
      }

      // Check staff account status
      if (user.status === 'Inactive') {
        return NextResponse.json(
          {
            success: false,
            code: 'ACCOUNT_INACTIVE',
            message: 'Your staff account is inactive. Please contact your company administrator.',
          },
          { status: 403 }
        );
      }

      // Check parent company status
      if (user.company_status === 'Inactive') {
        return NextResponse.json(
          {
            success: false,
            code: 'ACCOUNT_INACTIVE',
            message: 'Your company account is inactive. Please contact support.',
          },
          { status: 403 }
        );
      }

      const staffPermissions = buildPermissionState(
        {
          create_access: toPermissionBool(user.create_access),
          edit_access: toPermissionBool(user.edit_access),
          delete_access: toPermissionBool(user.delete_access),
        },
        false
      );

      const staffLogoutVersion = await getCompanyStaffLogoutVersion(user.company_id);

      // Create session payload for staff
      const sessionPayload = {
        id: user.id,
        userId: user.id,
        company_id: user.company_id,
        companyId: user.company_id,
        company_name: user.company_name,
        name: user.name,
        email: user.email,
        phone: user.contact,
        status: user.status,
        type: 'staff',
        role: user.role_type_name,
        role_type_name: user.role_type_name,
        user_role_type_id: user.user_role_type_id,
        create_access: staffPermissions.create_access,
        edit_access: staffPermissions.edit_access,
        delete_access: staffPermissions.delete_access,
        staffLogoutVersion,
      };

      const token = await signSessionToken(sessionPayload);
      const cookieOptions = getSessionCookieOptions({ request });

      const response = NextResponse.json(
        {
          success: true,
          message: 'Login successful',
          user: sessionPayload,
          permissions: staffPermissions,
          type: 'staff',
        },
        { status: 200 }
      );

      response.cookies.set(cookieOptions.name, token, cookieOptions);
      return response;
    }

    // ==========================================
    // 2. COMPANY LOGIN FLOW (DEFAULT)
    // ==========================================
    const rows = await query(
      'SELECT id, company_name, email, phone, password, status FROM company WHERE LOWER(email) = ? LIMIT 1',
      [cleanEmail]
    );

    // If email does not exist: return EMAIL_NOT_FOUND response
    if (!rows || rows.length === 0) {
      return NextResponse.json(
        {
          success: false,
          code: 'EMAIL_NOT_FOUND',
          message: 'Account not found. Please create an account.',
        },
        { status: 404 }
      );
    }

    const company = rows[0];

    // Verify submitted password against stored bcrypt hash
    const isPasswordValid = await bcrypt.compare(password, company.password);
    if (!isPasswordValid) {
      return NextResponse.json(
        {
          success: false,
          code: 'WRONG_PASSWORD',
          message: 'Wrong password',
        },
        { status: 401 }
      );
    }

    // Check company status: prevent inactive accounts from logging in
    if (company.status === 'Inactive') {
      return NextResponse.json(
        {
          success: false,
          code: 'ACCOUNT_INACTIVE',
          message: 'Your company account is inactive. Please contact support.',
        },
        { status: 403 }
      );
    }

    const adminPermissions = buildPermissionState(null, true);

    // Create secure authenticated session token
    const sessionPayload = {
      id: company.id,
      company_id: company.id,
      companyId: company.id,
      company_name: company.company_name,
      email: company.email,
      phone: company.phone,
      status: company.status,
      type: 'company',
      role: 'Company Admin',
      create_access: true,
      edit_access: true,
      delete_access: true,
    };

    const token = await signSessionToken(sessionPayload);
    const cookieOptions = getSessionCookieOptions({ request });

    const response = NextResponse.json(
      {
        success: true,
        message: 'Login successful',
        company: sessionPayload,
        permissions: adminPermissions,
        type: 'company',
      },
      { status: 200 }
    );

    // Set secure HTTP-only cookie
    response.cookies.set(cookieOptions.name, token, cookieOptions);

    return response;
  } catch (error) {
    console.error('Login API error:', error);
    return NextResponse.json(
      {
        success: false,
        code: 'SERVER_ERROR',
        message: 'An internal server error occurred. Please try again later.',
      },
      { status: 500 }
    );
  }
}
