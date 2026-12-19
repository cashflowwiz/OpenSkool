import PageBroadcast, { type Recherche } from '@/components/studio/messages/PageBroadcast';
import { exigerAdmin } from '@/lib/auth';

export const metadata = { title: 'SMS broadcast' };
export const maxDuration = 300;

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Recherche> }) {
  await exigerAdmin();
  return <PageBroadcast canal="sms" id={(await params).id} sp={await searchParams} />;
}
