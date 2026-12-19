// La diffusion d'un événement aux modules qui écoutent. Chaque module reçoit l'événement dans sa propre tâche : si
// l'un échoue, lui seul réessaie, et les autres ne le reçoivent pas deux fois.
import 'server-only';
import { lireEvenement, type Evenement } from './evenements';
import { planifier, type Gestionnaire } from './taches';

const ECOUTEURS: Record<string, () => Promise<{ ecouter: (e: Evenement) => Promise<void> }>> = {
  automatisations: () => import('./automatisations/ecoute'),
  webhooks: () => import('./webhooks/ecoute'),
  messages: () => import('./messages/ecoute'),
  affiliation: () => import('./affiliation/ecoute'),
  ventes: () => import('./ventes/ecoute'),
};

export const taches: Record<string, Gestionnaire> = {
  async diffuser(p) {
    for (const module of Object.keys(ECOUTEURS)) await planifier('evenement.ecouter', { id: p.id, module });
  },
  async ecouter(p) {
    const charge = ECOUTEURS[String(p.module)];
    const e = await lireEvenement(Number(p.id));
    if (!charge || !e) return;
    await (await charge()).ecouter(e);
  },
};
