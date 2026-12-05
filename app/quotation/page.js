import AuthenticatedLayout from '@/components/AuthenticatedLayout';
import QuotationPageView from '@/components/QuotationPageView';

export const metadata = {
  title: 'Quotation Management - Landmark Associates Centering Materials',
  description: 'Manage rental quotations, items, rates, and PDF downloads.',
};

export default function QuotationPage() {
  return (
    <AuthenticatedLayout>
      <QuotationPageView />
    </AuthenticatedLayout>
  );
}
