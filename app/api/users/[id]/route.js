import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { getCurrentCompany } from '@/lib/auth';
import { query, withTransaction } from '@/lib/db';
import { toPermissionBool } from '@/lib/permissionUtils';
import { logAuditTrail } from '@/lib/auditTrail';

/**
 * GET /api/users/[id]
 * Retrieves single user details for the logged-in company or self if staff.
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

    const { id } = await params;
    let userId;
    if (id === 'me') {
      userId = sessionUser.id;
    } else {
      userId = Number(id);
    }

    if (!userId || isNaN(userId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid user ID provided.' },
        { status: 400 }
      );
    }

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;

    // If staff user, ensure they can only view their own user profile
    if (sessionUser.type === 'staff' && userId !== sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', message: 'You can only view your own user profile.' },
        { status: 403 }
      );
    }

    const rows = await query(
      `SELECT 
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
       WHERE u.id = ? AND u.company_id = ? 
       LIMIT 1`,
      [userId, companyId]
    );

    if (!rows || rows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'User not found in your company.' },
        { status: 404 }
      );
    }

    const userRecord = rows[0];
    return NextResponse.json({
      success: true,
      user: {
        ...userRecord,
        create_access: toPermissionBool(userRecord.create_access),
        edit_access: toPermissionBool(userRecord.edit_access),
        delete_access: toPermissionBool(userRecord.delete_access),
      },
    });
  } catch (error) {
    console.error('GET /api/users/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to retrieve user.' },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/users/[id]
 * Updates user details for the logged-in company or allows staff user to update their own password.
 */
export async function PUT(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in.' },
        { status: 401 }
      );
    }

    const { id } = await params;
    let userId;
    if (id === 'me') {
      userId = sessionUser.id;
    } else {
      userId = Number(id);
    }

    if (!userId || isNaN(userId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid user ID provided.' },
        { status: 400 }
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

    // Verify user exists and belongs to this company
    const existing = await query(
      `SELECT id, name, contact, email, status, user_role_type_id, create_access, edit_access, delete_access FROM \`user\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [userId, companyId]
    );

    if (!existing || existing.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'User not found.' },
        { status: 404 }
      );
    }

    // ==========================================
    // 1. STAFF USER UPDATING THEIR OWN PASSWORD
    // ==========================================
    if (sessionUser.type === 'staff') {
      if (userId !== sessionUser.id) {
        return NextResponse.json(
          { success: false, code: 'FORBIDDEN', message: 'You can only update your own password.' },
          { status: 403 }
        );
      }

      const { password, confirmPassword } = body;
      if (!password || typeof password !== 'string' || !password.trim()) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'New password is required.' },
          { status: 400 }
        );
      }
      if (password.length < 6) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'New password must be at least 6 characters long.' },
          { status: 400 }
        );
      }
      if (confirmPassword && password !== confirmPassword) {
        return NextResponse.json(
          { success: false, code: 'PASSWORD_MISMATCH', message: 'New Password and Confirm New Password do not match.' },
          { status: 400 }
        );
      }

      const hashedPassword = await bcrypt.hash(password, 10);
      await withTransaction(async (conn) => {
        await conn.execute(
          `UPDATE \`user\` SET password = ? WHERE id = ? AND company_id = ?`,
          [hashedPassword, userId, companyId]
        );
        await logAuditTrail({
          tableName: 'user',
          rowId: userId,
          action: 'Update',
          sessionUser,
          connection: conn,
        });
      });

      return NextResponse.json({
        success: true,
        message: 'Password updated successfully.',
      });
    }

    // ==========================================
    // 2. COMPANY ACCOUNT MANAGING USERS
    // ==========================================
    if (sessionUser.type && sessionUser.type !== 'company') {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', message: 'Only company accounts can manage users.' },
        { status: 403 }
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

    // --- Duplicate Email Check (excluding current user) ---
    const duplicateEmail = await query(
      `SELECT id FROM \`user\` WHERE company_id = ? AND LOWER(email) = ? AND id != ? LIMIT 1`,
      [companyId, cleanEmail, userId]
    );
    if (duplicateEmail && duplicateEmail.length > 0) {
      return NextResponse.json(
        {
          success: false,
          code: 'DUPLICATE_EMAIL',
          message: 'Another user with this email address already exists in your company.',
        },
        { status: 409 }
      );
    }

    // --- Duplicate Contact Check (excluding current user) ---
    const duplicateContact = await query(
      `SELECT id FROM \`user\` WHERE company_id = ? AND contact = ? AND id != ? LIMIT 1`,
      [companyId, cleanContact, userId]
    );
    if (duplicateContact && duplicateContact.length > 0) {
      return NextResponse.json(
        {
          success: false,
          code: 'DUPLICATE_CONTACT',
          message: 'Another user with this contact number already exists in your company.',
        },
        { status: 409 }
      );
    }

    const nextCreateAccess =
      create_access !== undefined
        ? toPermissionBool(create_access)
        : toPermissionBool(existing[0].create_access);
    const nextEditAccess =
      edit_access !== undefined
        ? toPermissionBool(edit_access)
        : toPermissionBool(existing[0].edit_access);
    const nextDeleteAccess =
      delete_access !== undefined
        ? toPermissionBool(delete_access)
        : toPermissionBool(existing[0].delete_access);

    // --- Optional Password Update ---
    if (password && typeof password === 'string' && password.trim().length > 0) {
      if (password.length < 6) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'New password must be at least 6 characters long.' },
          { status: 400 }
        );
      }
      const hashedPassword = await bcrypt.hash(password, 10);
      await withTransaction(async (conn) => {
        await conn.execute(
          `UPDATE \`user\` 
           SET name = ?, contact = ?, email = ?, password = ?, status = ?, user_role_type_id = ?,
               create_access = ?, edit_access = ?, delete_access = ?
           WHERE id = ? AND company_id = ?`,
          [
            cleanName,
            cleanContact,
            cleanEmail,
            hashedPassword,
            cleanStatus,
            roleId,
            nextCreateAccess ? 1 : 0,
            nextEditAccess ? 1 : 0,
            nextDeleteAccess ? 1 : 0,
            userId,
            companyId,
          ]
        );
        await logAuditTrail({
          tableName: 'user',
          rowId: userId,
          action: 'Update',
          sessionUser,
          connection: conn,
        });
      });
    } else {
      // Update without changing existing password
      await withTransaction(async (conn) => {
        await conn.execute(
          `UPDATE \`user\` 
           SET name = ?, contact = ?, email = ?, status = ?, user_role_type_id = ?,
               create_access = ?, edit_access = ?, delete_access = ?
           WHERE id = ? AND company_id = ?`,
          [
            cleanName,
            cleanContact,
            cleanEmail,
            cleanStatus,
            roleId,
            nextCreateAccess ? 1 : 0,
            nextEditAccess ? 1 : 0,
            nextDeleteAccess ? 1 : 0,
            userId,
            companyId,
          ]
        );
        await logAuditTrail({
          tableName: 'user',
          rowId: userId,
          action: 'Update',
          sessionUser,
          connection: conn,
        });
      });
    }

    return NextResponse.json({
      success: true,
      message: 'User updated successfully.',
      user: {
        id: userId,
        company_id: companyId,
        name: cleanName,
        contact: cleanContact,
        email: cleanEmail,
        status: cleanStatus,
        user_role_type_id: roleId,
        role_type_name: roleRows[0].role_type_name,
        create_access: nextCreateAccess,
        edit_access: nextEditAccess,
        delete_access: nextDeleteAccess,
      },
    });
  } catch (error) {
    console.error('PUT /api/users/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to update user.' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/users/[id]
 * Deletes a user belonging to the logged-in company.
 */
export async function DELETE(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in.' },
        { status: 401 }
      );
    }

    if (sessionUser.type && sessionUser.type !== 'company') {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', message: 'Only company accounts can manage users.' },
        { status: 403 }
      );
    }

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const { id } = await params;
    const userId = Number(id);
    if (!userId || isNaN(userId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid user ID.' },
        { status: 400 }
      );
    }

    // Verify user exists and belongs to company
    const existing = await query(
      `SELECT id, name FROM \`user\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [userId, companyId]
    );

    if (!existing || existing.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'User not found in your company.' },
        { status: 404 }
      );
    }

    await withTransaction(async (conn) => {
      await conn.execute(
        `DELETE FROM \`user\` WHERE id = ? AND company_id = ?`,
        [userId, companyId]
      );
      await logAuditTrail({
        tableName: 'user',
        rowId: userId,
        action: 'Delete',
        sessionUser,
        connection: conn,
      });
    });

    return NextResponse.json({
      success: true,
      message: `User "${existing[0].name}" deleted successfully.`,
    });
  } catch (error) {
    console.error('DELETE /api/users/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to delete user.' },
      { status: 500 }
    );
  }
}

export const PATCH = PUT;

