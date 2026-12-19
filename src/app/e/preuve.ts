// Ce qu'on garde d'un accord ou d'un refus donné sur une page publique : d'où il vient, et le texte du bouton cliqué.
import 'server-only';
import { headers } from 'next/headers';
import { ipDe } from '@/lib/securite';
import type { PreuveAccord } from '@/lib/studio/contacts';

export async function preuve(source: string, wording: string, url: string): Promise<PreuveAccord> {
  const h = await headers();
  return { source, wording, url, ip: ipDe(h), user_agent: h.get('user-agent') };
}
