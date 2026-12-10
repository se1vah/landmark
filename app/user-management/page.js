import { redirect } from 'next/navigation';
import { getCurrentCompany } from '@/lib/auth';
import AuthenticatedLayout from '@/components/AuthenticatedLayout';
import UserManagementView from '@/components/UserManagementView';

export const metadata = {
  title: 'Staff Management - Centering Materials Management',
};

export default async function UserManagementPage() {
  const sessionUser = await getCurrentCompany();
  if (!sessionUser || sessionUser.type === 'staff' || (sessionUser.type && sessionUser.type !== 'company')) {
    redirect('/dashboard');
  }

  return (
    <AuthenticatedLayout>
      <UserManagementView />
    </AuthenticatedLayout>
  );
}
