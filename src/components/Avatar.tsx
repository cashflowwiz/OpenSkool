// La pastille d'un membre : sa photo de profil s'il en a une, sinon ses initiales.
import { initiales } from '@/lib/format';

export default function Avatar({ id, name, email, photo_maj, petit, admin, grand }: {
  id: string; name: string | null; email: string; photo_maj?: Date | string | null; petit?: boolean; admin?: boolean; grand?: boolean;
}) {
  const cls = `avatar${petit ? ' sm' : ''}${grand ? ' lg' : ''}${admin ? ' admin' : ''}`;
  if (photo_maj) {
    return <img className={`${cls} photo`} src={`/api/photo/${id}?v=${new Date(photo_maj).getTime()}`} alt="" />;
  }
  return <span className={cls}>{initiales(name, email)}</span>;
}
