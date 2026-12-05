import AuthenticatedLayout from '@/components/AuthenticatedLayout';
import PartiesAndSitesView from '@/components/PartiesAndSitesView';

export const metadata = {
  title: 'Parties & Sites - Landmark Associates Centering Materials',
};

export default function PartiesPage() {
  return (
    <AuthenticatedLayout>
      <PartiesAndSitesView />
    </AuthenticatedLayout>
  );
}
