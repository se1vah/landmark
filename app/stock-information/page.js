import AuthenticatedLayout from '@/components/AuthenticatedLayout';
import StockInformationView from '@/components/StockInformationView';

export const metadata = {
  title: 'Stock Information - Landmark Associates Centering Materials',
};

export default function StockInformationPage() {
  return (
    <AuthenticatedLayout>
      <StockInformationView />
    </AuthenticatedLayout>
  );
}
