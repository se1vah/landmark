import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query } from '@/lib/db';
import { buildPermissionState } from '@/lib/permissionUtils';

export async function GET() {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, message: 'Unauthenticated' },
        { status: 401 }
      );
    }

    // Check if staff user
    if (sessionUser.type === 'staff') {
      const userRows = await query(
        `SELECT u.id, u.company_id, u.name, u.contact, u.email, u.status, u.user_role_type_id,
                u.create_access, u.edit_access, u.delete_access,
                c.company_name, c.state AS company_state, c.company_logo,
                COALESCE(r.role_type_name, 'Staff') AS role_type_name
         FROM \`user\` u
         INNER JOIN \`company\` c ON u.company_id = c.id
         LEFT JOIN \`user_role_types\` r ON u.user_role_type_id = r.id
         WHERE u.id = ? LIMIT 1`,
        [sessionUser.id]
      );

      if (!userRows || userRows.length === 0) {
        return NextResponse.json(
          { success: false, message: 'User record not found' },
          { status: 404 }
        );
      }

      const user = userRows[0];
      const staffPermissions = buildPermissionState(user, false);
      return NextResponse.json({
        success: true,
        type: 'staff',
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          contact: user.contact,
          status: user.status,
          role: user.role_type_name,
          role_type_name: user.role_type_name,
          user_role_type_id: user.user_role_type_id,
          create_access: staffPermissions.create_access,
          edit_access: staffPermissions.edit_access,
          delete_access: staffPermissions.delete_access,
        },
        permissions: staffPermissions,
        company: {
          id: user.company_id,
          company_name: user.company_name,
          state: user.company_state || '',
          company_logo: user.company_logo || null,
        },
      });
    }

    // Fetch full fresh profile for company (excluding password)
    const rows = await query(
      `SELECT id, company_name, gstin, pan_number, address_line1, address_line2,
              city, district, state, pincode, phone, email, status, company_logo
       FROM company WHERE id = ? LIMIT 1`,
      [sessionUser.id]
    );

    if (!rows || rows.length === 0) {
      return NextResponse.json(
        { success: false, message: 'Company record not found' },
        { status: 404 }
      );
    }

    const company = rows[0];
    const adminPermissions = buildPermissionState(null, true);

    return NextResponse.json({
      success: true,
      type: 'company',
      company: {
        ...company,
        create_access: true,
        edit_access: true,
        delete_access: true,
      },
      permissions: adminPermissions,
    });
  } catch (error) {
    console.error('Auth check error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to verify session' },
      { status: 500 }
    );
  }
}
