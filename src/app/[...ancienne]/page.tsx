// Une adresse que le site ne connaît pas. Quand la personne a quitté systeme.io en gardant son domaine, ses anciens liens
// (publicités, e-mails déjà partis, moteurs de recherche) mènent à la page qui a remplacé la leur.
import { notFound, permanentRedirect } from 'next/navigation';
import { remplacante } from '@/lib/studio/reprise/liens';
import { rechercheDe } from '../f/PagePublique';

export default async function Ancienne({ params, searchParams }: { params: Promise<{ ancienne: string[] }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ici = await remplacante(`/${(await params).ancienne.join('/')}`);
  if (!ici) notFound();
  permanentRedirect(`${ici}${rechercheDe(await searchParams)}`);
}
