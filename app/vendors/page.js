import AuthenticatedLayout from '@/components/AuthenticatedLayout';
import VendorsPageView from '@/components/VendorsPageView';

export const metadata = {
  title: 'Vendors - Landmark Associates Centering Materials',
};

export default function VendorsPage() {
  return (
    <AuthenticatedLayout>
      <VendorsPageView />
    </AuthenticatedLayout>
  );
}
