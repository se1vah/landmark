import { redirect } from 'next/navigation';
import { getCurrentCompany } from '@/lib/auth';
import AuthenticatedLayout from '@/components/AuthenticatedLayout';
import ActivityHistoryView from '@/components/ActivityHistoryView';

export const metadata = {
  title: 'Activity History - Centering Materials Management',
};

export default async function ActivityHistoryPage() {
  const sessionUser = await getCurrentCompany();
  if (!sessionUser || sessionUser.type === 'staff' || (sessionUser.type && sessionUser.type !== 'company')) {
    redirect('/dashboard');
  }

  return (
    <AuthenticatedLayout>
      <ActivityHistoryView />
    </AuthenticatedLayout>
  );
}
