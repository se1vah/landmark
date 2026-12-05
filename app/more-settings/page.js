import AuthenticatedLayout from '@/components/AuthenticatedLayout';
import MoreSettingsView from '@/components/MoreSettingsView';

export const metadata = {
  title: 'More Settings - Landmark Associates Centering Materials',
};

export default function MoreSettingsPage() {
  return (
    <AuthenticatedLayout>
      <MoreSettingsView />
    </AuthenticatedLayout>
  );
}
