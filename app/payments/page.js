import AuthenticatedLayout from '@/components/AuthenticatedLayout';
import PaymentsPageView from '@/components/PaymentsPageView';

export const metadata = {
  title: 'Payments - Landmark Associates Centering Materials',
  description: 'Manage received payments, advance receipts, and vendor payouts.',
};

export default function PaymentsPage() {
  return (
    <AuthenticatedLayout>
      <PaymentsPageView />
    </AuthenticatedLayout>
  );
}
