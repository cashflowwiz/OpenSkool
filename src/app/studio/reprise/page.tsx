import { exigerAdmin } from '@/lib/auth';
import Reprise from '@/components/studio/reprise/Reprise';

export const metadata = { title: 'Move from systeme.io' };
export const maxDuration = 60;

export default async function Page({ searchParams }: { searchParams: Promise<{ onglet?: string; r?: string; nouveau?: string }> }) {
  await exigerAdmin();
  return <Reprise base="/studio/reprise" sp={await searchParams} />;
}
