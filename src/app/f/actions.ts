'use server';
// L'envoi d'un formulaire d'inscription par un visiteur. Rien de ce qu'il envoie n'est cru : voir
// src/lib/studio/tunnels/inscription.ts. Ici, seulement ce qui tient à la requête : adresse IP, cookies, redirection.
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { utilisateurCourant } from '@/lib/auth';
import { ipDe } from '@/lib/securite';
import { affilieCourant } from '@/lib/studio/affiliation/suivi';
import { inscrire } from '@/lib/studio/tunnels/inscription';
import { assurerVisiteur, lireProvenance, poserProvenance, provenanceCourante, reconnaitreContact } from '@/lib/studio/tunnels/visiteur';

export interface EtatInscription { erreur?: string; message?: string }

export async function inscription(_: EtatInscription, f: FormData): Promise<EtatInscription> {
  const h = await headers();
  const valeurs: Record<string, string> = {};
  let n = 0;
  for (const [k, v] of f.entries()) if (typeof v === 'string' && !k.startsWith('$') && n++ < 60) valeurs[k] = v.slice(0, 2000);
  // Sans le cookie posé à l'affichage (bloqué par le navigateur), la page d'où part le formulaire en dit encore l'essentiel.
  const gardee = await provenanceCourante();
  const touch = gardee?.p ?? lireProvenance(h.get('referer') ?? '', '', h.get('host') ?? '');
  const r = await inscrire({
    etapeId: valeurs.etape ?? '', blocId: valeurs.bloc ?? '', valeurs, ip: ipDe(h), userAgent: h.get('user-agent'),
    touch, affiliateId: await affilieCourant(), admin: (await utilisateurCourant())?.vraiAdmin === true,
  });
  if (!r.ok) return { erreur: r.erreur };
  if (r.contact) {
    await assurerVisiteur();
    await reconnaitreContact(r.contact, r.saisie);
    await poserProvenance(touch, true);
  }
  if (r.suite.type === 'adresse') redirect(r.suite.adresse);
  return { message: r.suite.message };
}
