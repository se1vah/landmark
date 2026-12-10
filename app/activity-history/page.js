import AuthenticatedLayout from '@/components/AuthenticatedLayout';
import ActivityHistoryView from '@/components/ActivityHistoryView';

export const metadata = {
  title: 'Activity History - Centering Materials Management',
};

export default function ActivityHistoryPage() {
  return (
    <AuthenticatedLayout>
      <ActivityHistoryView />
    </AuthenticatedLayout>
  );
}
