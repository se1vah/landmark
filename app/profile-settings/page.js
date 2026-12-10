import AuthenticatedLayout from '@/components/AuthenticatedLayout';
import ProfileSettingsView from '@/components/ProfileSettingsView';
import { getCurrentCompany } from '@/lib/auth';
import { query } from '@/lib/db';

export const metadata = {
  title: 'Profile Settings - Landmark Associates Centering Materials',
};

export default async function ProfileSettingsPage() {
  const sessionUser = await getCurrentCompany();
  const userType = sessionUser?.type === 'staff' ? 'staff' : 'company';
  const userId = sessionUser?.id || null;

  let initialData = null;
  try {
    if (userType === 'staff' && userId) {
      const companyId = sessionUser.company_id || sessionUser.companyId;
      const rows = await query(
        `SELECT 
          u.id, u.company_id, u.name, u.contact, u.email, u.status, u.user_role_type_id,
          COALESCE(r.role_type_name, 'Staff') AS role_type_name,
          c.company_name, c.company_logo,
          c.name_of_the_bank, c.account_name, c.account_no, c.ifc_code,
          c.qr_code, c.authorized_signature
         FROM \`user\` u
         INNER JOIN \`company\` c ON u.company_id = c.id
         LEFT JOIN \`user_role_types\` r ON u.user_role_type_id = r.id
         WHERE u.id = ? AND u.company_id = ?
         LIMIT 1`,
        [userId, companyId]
      );
      if (rows && rows.length > 0) {
        initialData = {
          id: rows[0].id,
          company_id: rows[0].company_id,
          name: rows[0].name || '',
          contact: rows[0].contact || '',
          email: rows[0].email || '',
          role_type_name: rows[0].role_type_name || 'Staff',
          status: rows[0].status || 'Active',
          company_name: rows[0].company_name || '',
          company_logo: rows[0].company_logo || '',
          name_of_the_bank: rows[0].name_of_the_bank || '',
          account_name: rows[0].account_name || '',
          account_no: rows[0].account_no || '',
          ifc_code: rows[0].ifc_code || '',
          qr_code: rows[0].qr_code || '',
          authorized_signature: rows[0].authorized_signature || '',
          user_role_type_id: rows[0].user_role_type_id,
        };
      }
    } else if (sessionUser?.id) {
      const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
      const rows = await query(
        `SELECT id, company_name, phone, email, gstin, pan_number,
                address_line1, address_line2, city, district, state, pincode,
                company_logo,
                name_of_the_bank, account_name, account_no, ifc_code,
                qr_code, authorized_signature
         FROM company
         WHERE id = ?
         LIMIT 1`,
        [companyId]
      );
      if (rows && rows.length > 0) {
        initialData = {
          id: rows[0].id || companyId,
          company_name: rows[0].company_name || '',
          company_logo: rows[0].company_logo || '',
          phone: rows[0].phone || '',
          email: rows[0].email || '',
          gstin: rows[0].gstin || '',
          pan_number: rows[0].pan_number || '',
          address_line1: rows[0].address_line1 || '',
          address_line2: rows[0].address_line2 || '',
          city: rows[0].city || '',
          district: rows[0].district || '',
          state: rows[0].state || '',
          pincode: rows[0].pincode || '',
          name_of_the_bank: rows[0].name_of_the_bank || '',
          account_name: rows[0].account_name || '',
          account_no: rows[0].account_no || '',
          ifc_code: rows[0].ifc_code || '',
          qr_code: rows[0].qr_code || '',
          authorized_signature: rows[0].authorized_signature || '',
          password: '',
          confirmPassword: '',
        };
      }
    }
  } catch (err) {
    console.error('Error prefetching profile data in page.js:', err);
  }

  return (
    <AuthenticatedLayout>
      <ProfileSettingsView
        initialUserType={userType}
        initialUserId={userId}
        initialData={initialData}
      />
    </AuthenticatedLayout>
  );
}
