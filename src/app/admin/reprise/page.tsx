// La même reprise, quand le site n'ouvre que l'espace membre : les formations et leurs élèves.
import { redirect } from 'next/navigation';
import { exigerAdmin } from '@/lib/auth';
import { studioOuvert } from '@/lib/outils';
import Reprise from '@/components/studio/reprise/Reprise';

export const metadata = { title: 'Move from systeme.io' };
export const maxDuration = 60;

export default async function Page({ searchParams }: { searchParams: Promise<{ onglet?: string; r?: string; nouveau?: string }> }) {
  await exigerAdmin();
  if (await studioOuvert()) redirect('/studio/reprise');
  return <main className="page studio"><Reprise base="/admin/reprise" sp={await searchParams} /></main>;
}
