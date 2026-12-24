// Qui a acheté, s'est abonné ou a touché une commission, avec le lien vers sa fiche. Une personne effacée n'a plus ni nom ni fiche.
import Link from 'next/link';
import { estEfface, nomMontre } from '@/lib/studio/contacts';

export default function Personne({ id, nom, email, classe }: { id: string; nom: string | null; email: string | null; classe?: string }) {
  return estEfface(email) ? <span className="muted">{nomMontre(nom, email)}</span> : <Link className={classe} href={`/studio/contacts/${id}`}>{nomMontre(nom, email)}</Link>;
}
