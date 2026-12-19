// L'administration des cours : un module du studio comme les autres, sous la même barre. Quand le site n'ouvre que
// l'espace membre (src/lib/outils.ts), elle est toute l'administration, sous la barre de l'espace.
import { exigerAdmin } from '@/lib/auth';
import { studioOuvert } from '@/lib/outils';
import Nav from '@/components/Nav';
import Pied from '@/components/Pied';
import StudioNav from '@/components/studio/StudioNav';
import '../studio/studio.css';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const u = await exigerAdmin();
  return (await studioOuvert()) ? <><StudioNav />{children}</> : <><Nav u={u} actif="admin" />{children}<Pied /></>;
}
