import AuthenticatedLayout from '@/components/AuthenticatedLayout';
import ChallanPageView from '@/components/ChallanPageView';

export const metadata = {
  title: 'Challan Management - Landmark Associates Centering Materials',
  description: 'Manage delivery challans, track site materials, vehicle numbers, and advance payments.',
};

export default function ChallanPage() {
  return (
    <AuthenticatedLayout>
      <ChallanPageView />
    </AuthenticatedLayout>
  );
}
