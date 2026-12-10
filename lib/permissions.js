import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { buildPermissionState, FULL_PERMISSIONS } from '@/lib/permissionUtils';

const ACTION_CONFIG = {
  create: {
    field: 'create_access',
    message: 'You do not have permission to create records.',
  },
  edit: {
    field: 'edit_access',
    message: 'You do not have permission to edit or update records.',
  },
  delete: {
    field: 'delete_access',
    message: 'You do not have permission to delete records.',
  },
};

/**
 * Resolve fresh permissions from the database using the authenticated session user's ID.
 * Company Admin accounts always receive full permissions by default.
 * Staff accounts always read create_access, edit_access, and delete_access from `user`.
 */
export async function resolveUserPermissions(sessionUser) {
  if (!sessionUser || !sessionUser.id) {
    return {
      authenticated: false,
      active: false,
      permissions: null,
    };
  }

  if (sessionUser.type !== 'staff') {
    return {
      authenticated: true,
      active: true,
      permissions: { ...FULL_PERMISSIONS },
    };
  }

  const companyId = sessionUser.company_id || sessionUser.companyId;
  if (!companyId) {
    return {
      authenticated: true,
      active: false,
      permissions: buildPermissionState(null, false),
    };
  }

  const rows = await query(
    `SELECT u.id, u.status, u.create_access, u.edit_access, u.delete_access,
            c.status AS company_status
     FROM \`user\` u
     INNER JOIN \`company\` c ON u.company_id = c.id
     WHERE u.id = ? AND u.company_id = ?
     LIMIT 1`,
    [sessionUser.id, companyId]
  );

  if (!rows || rows.length === 0) {
    return {
      authenticated: true,
      active: false,
      permissions: buildPermissionState(null, false),
    };
  }

  const user = rows[0];
  const isActive = user.status === 'Active' && user.company_status === 'Active';

  return {
    authenticated: true,
    active: isActive,
    permissions: buildPermissionState(user, false),
  };
}

/**
 * Enforce Create, Edit, or Delete permission for an authenticated API request.
 * Returns null if allowed, or a ready-to-return NextResponse (401 or 403) if denied.
 */
export async function requireActionPermission(sessionUser, action) {
  if (!sessionUser || !sessionUser.id) {
    return NextResponse.json(
      { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in.' },
      { status: 401 }
    );
  }

  // Company Admin retains full access without staff permission checks
  if (sessionUser.type !== 'staff') {
    return null;
  }

  const actionMeta = ACTION_CONFIG[action];
  if (!actionMeta) {
    throw new Error(`Invalid permission action: ${action}`);
  }

  const resolved = await resolveUserPermissions(sessionUser);
  if (!resolved.active) {
    return NextResponse.json(
      {
        success: false,
        code: 'FORBIDDEN',
        message: 'Your staff account is inactive or unavailable.',
      },
      { status: 403 }
    );
  }

  if (!resolved.permissions[actionMeta.field]) {
    return NextResponse.json(
      {
        success: false,
        code: 'FORBIDDEN',
        message: actionMeta.message,
      },
      { status: 403 }
    );
  }

  return null;
}
