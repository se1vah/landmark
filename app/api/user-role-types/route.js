import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query, withTransaction } from '@/lib/db';
import { logAuditTrail } from '@/lib/auditTrail';

/**
 * GET /api/user-role-types
 * Retrieves all role types for the currently logged-in company.
 */
export async function GET() {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to view role types.' },
        { status: 401 }
      );
    }

    const companyId = sessionUser.id;

    // Fetch existing roles for this company
    const roles = await query(
      `SELECT id, company_id, role_type_name, description 
       FROM user_role_types 
       WHERE company_id = ? 
       ORDER BY id ASC`,
      [companyId]
    );

    return NextResponse.json({
      success: true,
      roles: roles || [],
    });
  } catch (error) {
    console.error('GET /api/user-role-types error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to fetch user role types.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/user-role-types
 * Creates a new user role type for the logged-in company.
 */
export async function POST(request) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to create a role type.' },
        { status: 401 }
      );
    }

    if (sessionUser.type && sessionUser.type !== 'company') {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', message: 'Only company accounts can create and manage role types.' },
        { status: 403 }
      );
    }

    const companyId = sessionUser.id;

    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, code: 'INVALID_JSON', message: 'Invalid JSON request payload.' },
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

    // Check for duplicate role name within this company
    const existing = await query(
      `SELECT id FROM user_role_types WHERE company_id = ? AND LOWER(role_type_name) = LOWER(?) LIMIT 1`,
      [companyId, cleanRoleName]
    );

    if (existing && existing.length > 0) {
      return NextResponse.json(
        {
          success: false,
          code: 'DUPLICATE_ROLE',
          message: `A role named "${cleanRoleName}" already exists in your company.`,
        },
        { status: 409 }
      );
    }

    const newRoleId = await withTransaction(async (conn) => {
      const [result] = await conn.execute(
        `INSERT INTO user_role_types (company_id, role_type_name, description) VALUES (?, ?, ?)`,
        [companyId, cleanRoleName, cleanDescription]
      );

      const insertedId = result.insertId;
      await logAuditTrail({
        tableName: 'user_role_types',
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
        message: 'Role type created successfully.',
        role: {
          id: newRoleId,
          company_id: companyId,
          role_type_name: cleanRoleName,
          description: cleanDescription,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('POST /api/user-role-types error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to create role type.' },
      { status: 500 }
    );
  }
}
