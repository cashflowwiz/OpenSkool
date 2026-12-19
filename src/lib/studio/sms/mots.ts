// Les mots qu'on envoie pour arrêter, reprendre ou demander de l'aide, en anglais et en français. Seul un message qui ne
// dit que cela compte : « stop by tomorrow? » est une réponse, pas une désinscription.
export type Mot = 'STOP' | 'START' | 'HELP';

// Twilio répond lui-même à ces mots-là et bloque le numéro de son côté : leur répondre ferait deux SMS.
const TWILIO: Record<string, Mot> = {
  STOP: 'STOP', STOPALL: 'STOP', UNSUBSCRIBE: 'STOP', END: 'STOP', QUIT: 'STOP', CANCEL: 'STOP', REVOKE: 'STOP', OPTOUT: 'STOP',
  START: 'START', UNSTOP: 'START', HELP: 'HELP', INFO: 'HELP',
};
const AUTRES: Record<string, Mot> = {
  'STOP ALL': 'STOP', 'OPT OUT': 'STOP', 'STOP SMS': 'STOP', 'STOP PUB': 'STOP', 'STOP PLEASE': 'STOP', 'PLEASE STOP': 'STOP', 'STOP SVP': 'STOP', 'SMS STOP': 'STOP',
  ARRET: 'STOP', ARRETE: 'STOP', ARRETER: 'STOP', ARRETEZ: 'STOP', STOPPER: 'STOP', STOPPEZ: 'STOP',
  DESINSCRIRE: 'STOP', DESINSCRIPTION: 'STOP', 'ME DESINSCRIRE': 'STOP', 'SE DESINSCRIRE': 'STOP', DESABONNER: 'STOP', DESABONNEMENT: 'STOP', 'ME DESABONNER': 'STOP',
  REPRENDRE: 'START', REPRISE: 'START', REABONNER: 'START', 'ME REABONNER': 'START', REINSCRIRE: 'START',
  AIDE: 'HELP',
};
const ANGLAIS = new Set(['STOP ALL', 'OPT OUT', 'STOP PLEASE', 'PLEASE STOP']);

export interface Lecture { mot: Mot; parTwilio: boolean; langue: 'en' | 'fr' }

export function lireMot(corps: string): Lecture | null {
  const s = corps.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (Object.prototype.hasOwnProperty.call(TWILIO, s)) return { mot: TWILIO[s], parTwilio: true, langue: 'en' };
  if (Object.prototype.hasOwnProperty.call(AUTRES, s)) return { mot: AUTRES[s], parTwilio: false, langue: ANGLAIS.has(s) ? 'en' : 'fr' };
  return null;
}

export function reponseAuMot(l: Lecture, marque: string, contact: string | null): string {
  if (l.langue === 'fr') {
    if (l.mot === 'STOP') return `${marque} : vous ne recevrez plus nos SMS. Répondez REPRENDRE pour les recevoir à nouveau.`;
    if (l.mot === 'START') return `${marque} : vous recevrez à nouveau nos SMS. Répondez STOP pour arrêter.`;
    return `${marque} : répondez STOP pour ne plus recevoir nos SMS.${contact ? ` Contact : ${contact}` : ''}`;
  }
  if (l.mot === 'STOP') return `${marque}: you won't receive our texts anymore. Reply START to get them again.`;
  if (l.mot === 'START') return `${marque}: you will receive our texts again. Reply STOP to opt out.`;
  return `${marque}: reply STOP to stop our texts.${contact ? ` Contact: ${contact}` : ''}`;
}
