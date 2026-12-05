import AuthenticatedLayout from '@/components/AuthenticatedLayout';
import DashboardPageView from '@/components/DashboardPageView';

export const metadata = {
  title: 'Dashboard - Landmark Associates Centering Materials',
};

export default function DashboardPage() {
  return (
    <AuthenticatedLayout>
      <DashboardPageView />
    </AuthenticatedLayout>
  );
}
