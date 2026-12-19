// Les deux boutons d'une étape « upsell » ou « downsell » : oui (débit de la carte déjà enregistrée, en un clic) et non.
// Posés par le bloc « offer » des pages de tunnel. Sans passage en caisse valable, la page renvoie au bon de commande.
import Link from 'next/link';
import { fuseau } from '@/lib/config';
import { one } from '@/lib/db';
import { montant } from '@/lib/studio/argent';
import { calculer, phraseAccord, phrasePrix } from '@/lib/studio/ventes/calcul';
import { caisseCourante, unClicOuvert } from '@/lib/studio/ventes/jeton';
import { lireEtapeVente } from '@/lib/studio/ventes/lecture';
import FormOffre, { BoutonSuite, type Choix } from './FormOffre';
import './caisse.css';

const Message = ({ children }: { children: React.ReactNode }) => <div className="ve"><div className="ve-cadre ve-vide">{children}</div></div>;

export default async function BoutonsOffre({ etapeId, oui, non, apercu = false }: { etapeId: string; oui?: string; non?: string; apercu?: boolean }) {
  const etape = await lireEtapeVente(etapeId);
  if (!etape) return null;
  const principaux = etape.prix.filter((p) => p.role === 'main');
  if (apercu && principaux.length === 0) return <Message><b>Choose the offer of this page in the step settings.</b></Message>;
  const caisse = apercu ? null : await caisseCourante();

  if (!apercu) {
    const ici = caisse && caisse.funnel_id === etape.funnel_id && caisse.status === 'paid' ? caisse : null;
    if (ici && (await one(`select 1 from sale_items where sale_id = $1 and step_id = $2 and status in ('paid','refunded')`, [ici.sale_id, etape.id]))) {
      return <Message><b>This is already in your order.</b><BoutonSuite etapeId={etape.id} /></Message>;
    }
    if (!unClicOuvert(caisse, etape.funnel_id)) {
      const bon = await one<{ tunnel: string; slug: string }>(
        `select f.slug as tunnel, s.slug from funnel_steps s join funnels f on f.id = s.funnel_id where s.funnel_id = $1 and s.kind = 'checkout' and s.published order by s.position limit 1`, [etape.funnel_id]);
      return <Message><b>This offer is only open right after your order.</b>{bon ? <Link className="ve-btn" href={`/f/${bon.tunnel}/${bon.slug}`}>Go to the order form</Link> : null}</Message>;
    }
    if (principaux.filter((p) => !p.epuise && p.currency === caisse.currency).length === 0) return <Message><b>This offer has ended.</b><BoutonSuite etapeId={etape.id} /></Message>;
  }
  const carte = apercu || Boolean(caisse?.payment_method_ref);
  const maintenant = new Date(), tz = fuseau();
  const choix = principaux.filter((p) => apercu || (!p.epuise && p.currency === caisse!.currency)).map((p): Choix => {
    const c = calculer([{ prix: p, role: 'main' }], null, maintenant);
    const suite = !c.carte ? 'Free. Added to your order.'
      : !carte ? 'You’ll enter your card on the next page.'
        : c.total_cents > 0 ? `${montant(c.total_cents, c.devise)} will be charged to the card you just used.` : 'Nothing to pay today. We’ll use the card you just used.';
    return { id: p.id, offre: p.offre, titre: p.titre || (p.label && p.label !== p.offre ? p.label : p.offre), prix: phrasePrix(p), texte: p.texte, description: p.texte || p.offre_description, aujourdhui_cents: c.total_cents, suite, accord: phraseAccord(c, { offresSuivantes: false, fuseau: tz }) };
  });
  return <div className="ve"><FormOffre etapeId={etape.id} choix={choix} oui={oui || 'Yes, add it to my order'} non={non || 'No thanks'} apercu={apercu} /></div>;
}
