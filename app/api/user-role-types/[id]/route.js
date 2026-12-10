import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query, withTransaction } from '@/lib/db';
import { logAuditTrail } from '@/lib/auditTrail';

/**
 * GET /api/user-role-types/[id]
 * Retrieves a single role type belonging to the logged-in company.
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
    const roleId = Number(id);
    if (!roleId || isNaN(roleId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid role ID provided.' },
        { status: 400 }
      );
    }

    const rows = await query(
      `SELECT id, company_id, role_type_name, description 
       FROM user_role_types 
       WHERE id = ? AND company_id = ? 
       LIMIT 1`,
      [roleId, sessionUser.id]
    );

    if (!rows || rows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Role type not found.' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      role: rows[0],
    });
  } catch (error) {
    console.error('GET /api/user-role-types/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to fetch role type.' },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/user-role-types/[id]
 * Updates an existing role type belonging to the logged-in company.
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

    if (sessionUser.type && sessionUser.type !== 'company') {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', message: 'Only company accounts can update role types.' },
        { status: 403 }
      );
    }

    const { id } = await params;
    const roleId = Number(id);
    if (!roleId || isNaN(roleId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid role ID.' },
        { status: 400 }
      );
    }

    // Verify role belongs to current company
    const existing = await query(
      `SELECT id FROM user_role_types WHERE id = ? AND company_id = ? LIMIT 1`,
      [roleId, sessionUser.id]
    );

    if (!existing || existing.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Role type not found.' },
        { status: 404 }
      );
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, code: 'INVALID_JSON', message: 'Invalid JSON payload.' },
        { status: 400 }
      );
    }

    const { role_type_name, description } = body;

    if (!role_type_name || typeof role_type_name !== 'string' || !role_type_name.trim()) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Role type name is required.' },
        { status: 400 }
      );
    }

    const cleanRoleName = role_type_name.trim();
    if (cleanRoleName.length > 100) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Role type name must not exceed 100 characters.' },
        { status: 400 }
      );
    }

    const cleanDescription = description && typeof description === 'string' && description.trim()
      ? description.trim()
      : null;

    // Check duplicate name for another role in the same company
    const duplicate = await query(
      `SELECT id FROM user_role_types WHERE company_id = ? AND LOWER(role_type_name) = LOWER(?) AND id != ? LIMIT 1`,
      [sessionUser.id, cleanRoleName, roleId]
    );

    if (duplicate && duplicate.length > 0) {
      return NextResponse.json(
        {
          success: false,
          code: 'DUPLICATE_ROLE',
          message: `Another role named "${cleanRoleName}" already exists in your company.`,
        },
        { status: 409 }
      );
    }

    await withTransaction(async (conn) => {
      await conn.execute(
        `UPDATE user_role_types SET role_type_name = ?, description = ? WHERE id = ? AND company_id = ?`,
        [cleanRoleName, cleanDescription, roleId, sessionUser.id]
      );

      await logAuditTrail({
        tableName: 'user_role_types',
        rowId: roleId,
        action: 'Update',
        sessionUser,
        connection: conn,
      });
    });

    return NextResponse.json({
      success: true,
      message: 'Role type updated successfully.',
      role: {
        id: roleId,
        company_id: sessionUser.id,
        role_type_name: cleanRoleName,
        description: cleanDescription,
      },
    });
  } catch (error) {
    console.error('PUT /api/user-role-types/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to update role type.' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/user-role-types/[id]
 * Deletes a role type if it belongs to the logged-in company and is not currently assigned to users.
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
        { success: false, code: 'FORBIDDEN', message: 'Only company accounts can delete role types.' },
        { status: 403 }
      );
    }

    const { id } = await params;
    const roleId = Number(id);
    if (!roleId || isNaN(roleId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid role ID.' },
        { status: 400 }
      );
    }

    // Verify role belongs to current company
    const existing = await query(
      `SELECT id, role_type_name FROM user_role_types WHERE id = ? AND company_id = ? LIMIT 1`,
      [roleId, sessionUser.id]
    );

    if (!existing || existing.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Role type not found.' },
        { status: 404 }
      );
    }

    // Check if any users in this company are assigned this role
    const assignedUsers = await query(
      `SELECT COUNT(*) as userCount FROM \`user\` WHERE company_id = ? AND user_role_type_id = ?`,
      [sessionUser.id, roleId]
    );

    const count = assignedUsers[0]?.userCount || 0;
    if (count > 0) {
      return NextResponse.json(
        {
          success: false,
          code: 'ROLE_IN_USE',
          message: `Cannot delete "${existing[0].role_type_name}" because it is currently assigned to ${count} user(s). Please reassign those users first.`,
        },
        { status: 400 }
      );
    }

    await withTransaction(async (conn) => {
      await conn.execute(
        `DELETE FROM user_role_types WHERE id = ? AND company_id = ?`,
        [roleId, sessionUser.id]
      );

      await logAuditTrail({
        tableName: 'user_role_types',
        rowId: roleId,
        action: 'Delete',
        sessionUser,
        connection: conn,
      });
    });

    return NextResponse.json({
      success: true,
      message: 'Role type deleted successfully.',
    });
  } catch (error) {
    console.error('DELETE /api/user-role-types/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to delete role type.' },
      { status: 500 }
    );
  }
}
