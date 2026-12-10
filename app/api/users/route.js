import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { getCurrentCompany } from '@/lib/auth';
import { query, withTransaction } from '@/lib/db';
import { toPermissionBool } from '@/lib/permissionUtils';
import { logAuditTrail } from '@/lib/auditTrail';

/**
 * GET /api/users
 * Retrieves users belonging to the currently logged-in company.
 * Joins user_role_types to display role_type_name instead of role ID.
 * Excludes sensitive fields like password.
 */
export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const emailParam = searchParams.get('email')?.trim().toLowerCase();

    // If looking up by email (used by staff login flow to get company_id)
    if (emailParam) {
      const userRows = await query(
        `SELECT id, company_id, name, contact, email, status, user_role_type_id
         FROM \`user\`
         WHERE LOWER(email) = ?
         LIMIT 1`,
        [emailParam]
      );

      if (!userRows || userRows.length === 0) {
        return NextResponse.json(
          { success: false, code: 'NOT_FOUND', message: 'User not found.' },
          { status: 404 }
        );
      }

      return NextResponse.json({
        success: true,
        user: userRows[0],
        company_id: userRows[0].company_id,
      });
    }

    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to view users.' },
        { status: 401 }
      );
    }

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const searchQuery = searchParams.get('search')?.trim() || '';

    let sql = `
      SELECT 
        u.id,
        u.company_id,
        u.name,
        u.contact,
        u.email,
        u.status,
        u.user_role_type_id,
        u.create_access,
        u.edit_access,
        u.delete_access,
        COALESCE(r.role_type_name, 'Unassigned') AS role_type_name
      FROM \`user\` u
      LEFT JOIN \`user_role_types\` r 
        ON u.user_role_type_id = r.id AND u.company_id = r.company_id
      WHERE u.company_id = ?
    `;

    const params = [companyId];

    // If staff user, restrict strictly to their own user record
    if (sessionUser.type === 'staff') {
      sql += ` AND u.id = ?`;
      params.push(sessionUser.id);
    } else if (searchQuery) {
      sql += ` AND (
        u.name LIKE ? OR 
        u.contact LIKE ? OR 
        u.email LIKE ? OR 
        r.role_type_name LIKE ? OR 
        u.status LIKE ?
      )`;
      const pattern = `%${searchQuery}%`;
      params.push(pattern, pattern, pattern, pattern, pattern);
    }

    sql += ` ORDER BY u.id DESC`;

    const users = await query(sql, params);
    const normalizedUsers = (users || []).map((u) => ({
      ...u,
      create_access: toPermissionBool(u.create_access),
      edit_access: toPermissionBool(u.edit_access),
      delete_access: toPermissionBool(u.delete_access),
    }));

    return NextResponse.json({
      success: true,
      users: normalizedUsers,
      user: normalizedUsers.length > 0 ? normalizedUsers[0] : null,
    });
  } catch (error) {
    console.error('GET /api/users error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to retrieve users.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/users
 * Creates a new user record under the logged-in company.
 * Validates unique email and contact per company, hashes password, and links valid role.
 */
export async function POST(request) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to create a user.' },
        { status: 401 }
      );
    }

    if (sessionUser.type && sessionUser.type !== 'company') {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', message: 'Only company accounts can create and manage users.' },
        { status: 403 }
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

    const {
      name,
      contact,
      email,
      password,
      user_role_type_id,
      status,
      create_access,
      edit_access,
      delete_access,
    } = body;

    // --- Validation: Name ---
    if (!name || typeof name !== 'string' || !name.trim()) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Name is required.' },
        { status: 400 }
      );
    }
    const cleanName = name.trim();
    if (cleanName.length > 100) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Name must not exceed 100 characters.' },
        { status: 400 }
      );
    }

    // --- Validation: Contact ---
    if (!contact || typeof contact !== 'string' || !contact.trim()) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Contact number is required.' },
        { status: 400 }
      );
    }
    const cleanContact = contact.trim();
    if (cleanContact.length < 5 || cleanContact.length > 20) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Contact number must be between 5 and 20 digits/characters.' },
        { status: 400 }
      );
    }

    // --- Validation: Email ---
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

    // --- Validation: Password ---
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

    // --- Validation: User Role Type ---
    const roleId = Number(user_role_type_id);
    if (!roleId || isNaN(roleId)) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Please select a valid user role type.' },
        { status: 400 }
      );
    }

    // Ensure role exists and belongs to this company
    const roleRows = await query(
      `SELECT id, role_type_name FROM \`user_role_types\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [roleId, companyId]
    );
    if (!roleRows || roleRows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ROLE', message: 'Selected role does not exist or belong to your company.' },
        { status: 400 }
      );
    }

    // --- Validation: Status ---
    const cleanStatus = status === 'Inactive' ? 'Inactive' : 'Active';

    // --- Duplicate Email Check within Company ---
    const duplicateEmail = await query(
      `SELECT id FROM \`user\` WHERE company_id = ? AND LOWER(email) = ? LIMIT 1`,
      [companyId, cleanEmail]
    );
    if (duplicateEmail && duplicateEmail.length > 0) {
      return NextResponse.json(
        {
          success: false,
          code: 'DUPLICATE_EMAIL',
          message: 'A user with this email address already exists in your company.',
        },
        { status: 409 }
      );
    }

    // --- Duplicate Contact Check within Company ---
    const duplicateContact = await query(
      `SELECT id FROM \`user\` WHERE company_id = ? AND contact = ? LIMIT 1`,
      [companyId, cleanContact]
    );
    if (duplicateContact && duplicateContact.length > 0) {
      return NextResponse.json(
        {
          success: false,
          code: 'DUPLICATE_CONTACT',
          message: 'A user with this contact number already exists in your company.',
        },
        { status: 409 }
      );
    }

    // --- Hash Password with bcryptjs ---
    const hashedPassword = await bcrypt.hash(password, 10);

    // --- Access Permissions (default false / denied unless explicitly granted) ---
    const createAccess = toPermissionBool(create_access);
    const editAccess = toPermissionBool(edit_access);
    const deleteAccess = toPermissionBool(delete_access);

    // --- Insert User Record ---
    const newUserId = await withTransaction(async (conn) => {
      const [insertResult] = await conn.execute(
        `INSERT INTO \`user\` (company_id, name, contact, email, password, status, user_role_type_id, create_access, edit_access, delete_access)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          companyId,
          cleanName,
          cleanContact,
          cleanEmail,
          hashedPassword,
          cleanStatus,
          roleId,
          createAccess ? 1 : 0,
          editAccess ? 1 : 0,
          deleteAccess ? 1 : 0,
        ]
      );

      const insertedId = insertResult.insertId;
      await logAuditTrail({
        tableName: 'user',
        rowId: insertedId,
        action: 'Create',
        sessionUser,
        connection: conn,
      });

      return insertedId;
    });

    return NextResponse.json(
      {
        success: true,
        message: 'User created successfully.',
        user: {
          id: newUserId,
          company_id: companyId,
          name: cleanName,
          contact: cleanContact,
          email: cleanEmail,
          status: cleanStatus,
          user_role_type_id: roleId,
          role_type_name: roleRows[0].role_type_name,
          create_access: createAccess,
          edit_access: editAccess,
          delete_access: deleteAccess,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('POST /api/users error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to create user.' },
      { status: 500 }
    );
  }
}
