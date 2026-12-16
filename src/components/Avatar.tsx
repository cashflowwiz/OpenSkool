// La pastille d'un membre : sa photo de profil s'il en a une, sinon ses initiales.
import { initiales } from '@/lib/format';

// niveau : le niveau du membre (points), posé en pastille en bas à droite, comme chez Skool.
export default function Avatar({ id, name, email, photo_maj, petit, admin, grand, niveau }: {
  id: string; name: string | null; email: string; photo_maj?: Date | string | null; petit?: boolean; admin?: boolean; grand?: boolean; niveau?: number;
}) {
  const cls = `avatar${petit ? ' sm' : ''}${grand ? ' lg' : ''}${admin ? ' admin' : ''}`;
  const pastille = photo_maj
    ? <img className={`${cls} photo`} src={`/api/photo/${id}?v=${new Date(photo_maj).getTime()}`} alt="" />
    : <span className={cls}>{initiales(name, email)}</span>;
  if (!niveau) return pastille;
  return <span className={`avatar-niv${grand ? ' lg' : ''}`}>{pastille}<i aria-label={`Niveau ${niveau}`}>{niveau}</i></span>;
}
