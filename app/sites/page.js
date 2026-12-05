import AuthenticatedLayout from '@/components/AuthenticatedLayout';
import SitesPageView from '@/components/SitesPageView';

export const metadata = {
  title: 'Sites - Landmark Associates Centering Materials',
};

export default function SitesPage() {
  return (
    <AuthenticatedLayout>
      <SitesPageView />
    </AuthenticatedLayout>
  );
}
