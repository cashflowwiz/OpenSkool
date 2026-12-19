import PageBroadcast, { type Recherche } from '@/components/studio/messages/PageBroadcast';
import { exigerAdmin } from '@/lib/auth';

export const metadata = { title: 'Broadcast' };
export const maxDuration = 300;

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Recherche> }) {
  await exigerAdmin();
  return <PageBroadcast canal="email" id={(await params).id} sp={await searchParams} />;
}
