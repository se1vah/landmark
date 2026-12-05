import AuthenticatedLayout from '@/components/AuthenticatedLayout';
import InvoicesPageView from '@/components/InvoicesPageView';

export const metadata = {
  title: 'Invoices - Landmark Associates Centering Materials',
};

export default function InvoicesPage() {
  return (
    <AuthenticatedLayout>
      <InvoicesPageView />
    </AuthenticatedLayout>
  );
}
