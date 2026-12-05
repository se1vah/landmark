import AuthenticatedLayout from '@/components/AuthenticatedLayout';
import MaterialsPageView from '@/components/MaterialsPageView';

export const metadata = {
  title: 'Materials - Landmark Associates Centering Materials',
};

export default function MaterialsPage() {
  return (
    <AuthenticatedLayout>
      <MaterialsPageView />
    </AuthenticatedLayout>
  );
}
