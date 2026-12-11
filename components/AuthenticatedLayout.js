import { redirect } from 'next/navigation';
import { getCurrentCompany } from '@/lib/auth';
import { query } from '@/lib/db';
import { buildPermissionState } from '@/lib/permissionUtils';
import { getCompanyStaffLogoutVersion } from '@/lib/staffLogoutEvents';
import Header from '@/components/Header';
import Sidebar from '@/components/Sidebar';
import AuthenticatedShell from '@/components/AuthenticatedShell';
import { PermissionProvider } from '@/components/PermissionContext';

export default async function AuthenticatedLayout({ children }) {
  const sessionUser = await getCurrentCompany();

  if (!sessionUser || !sessionUser.id) {
    redirect('/api/logout?reason=no_session');
  }

  // Verify account exists and has Active status
  let rows = [];
  try {
    if (sessionUser.type === 'staff') {
      rows = await query(
        `SELECT u.id, u.name, u.status, u.create_access, u.edit_access, u.delete_access,
                c.company_name, c.status AS company_status, c.company_logo 
         FROM \`user\` u 
         INNER JOIN \`company\` c ON u.company_id = c.id 
         WHERE u.id = ? LIMIT 1`,
        [sessionUser.id]
      );
      if (!rows || rows.length === 0 || rows[0].status !== 'Active' || rows[0].company_status !== 'Active') {
        redirect('/api/logout?reason=invalid_session');
      }
      const companyId = Number(sessionUser.company_id || sessionUser.companyId);
      const latestLogoutVersion = await getCompanyStaffLogoutVersion(companyId);
      if (latestLogoutVersion > Number(sessionUser.staffLogoutVersion || 0)) {
        redirect('/api/logout?reason=all_staff_logout');
      }
    } else {
      rows = await query(
        'SELECT id, company_name, status, company_logo FROM company WHERE id = ? LIMIT 1',
        [sessionUser.id]
      );
      if (!rows || rows.length === 0 || rows[0].status !== 'Active') {
        redirect('/api/logout?reason=invalid_session');
      }
    }
  } catch (err) {
    console.error('Database connection or query error in layout:', err);
    redirect('/api/logout?reason=db_error');
  }

  const userType = sessionUser.type === 'staff' ? 'staff' : 'company';
  const companyName = rows[0]?.company_name || sessionUser.company_name || '';
  const companyLogo = rows[0]?.company_logo || '';
  const userName = userType === 'staff'
    ? (rows[0]?.name || sessionUser.name || 'Staff')
    : companyName;
  const initialPermissions = userType === 'staff'
    ? buildPermissionState(rows[0], false)
    : buildPermissionState(null, true);

  return (
    <PermissionProvider initialPermissions={initialPermissions}>
      <AuthenticatedShell
        companyName={companyName}
        companyLogo={companyLogo}
        userName={userName}
        userType={userType}
      >
        {children}
      </AuthenticatedShell>
    </PermissionProvider>
  );
}
