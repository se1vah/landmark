import { redirect } from 'next/navigation';
import { getCurrentCompany } from '@/lib/auth';

export default async function HomePage() {
  const company = await getCurrentCompany();
  if (company && company.id) {
    redirect('/dashboard');
  } else {
    redirect('/login');
  }
}
