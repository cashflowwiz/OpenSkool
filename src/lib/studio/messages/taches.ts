// Les tâches différées de ce module (src/lib/studio/taches.ts) : « messages.<nom> ».
import 'server-only';
import type { Gestionnaire } from '../taches';
import { envoyerLot, lancer } from './broadcasts';
import { renvoyerEmail, type EmailContact } from './envoi';
import { avancerSequence, relancerTermines, replanifierSequence } from './sequences';

export const taches: Record<string, Gestionnaire> = {
  broadcast_lancer: (p) => lancer(String(p.id)),
  broadcast_lot: (p) => envoyerLot(String(p.id), Number(p.n) || 1, Number(p.pause) || 0),
  renvoyer: (p) => renvoyerEmail(String(p.id), String(p.contact_id), p.m as EmailContact),
  sequence_avancer: (p) => avancerSequence(String(p.s), String(p.c), Number(p.at)),
  sequence_replanifier: (p) => replanifierSequence(String(p.sequence_id)),
  sequence_relancer: (p) => relancerTermines(String(p.sequence_id)),
};
