// Les réglages des SMS : l'expéditeur et les heures permises (table meta, en clair), et les clés Twilio (chiffrées par
// src/lib/reglages.ts, jamais réaffichées).
import 'server-only';
import { EN_PROD, siteDemo, siteUrl } from '../../config';
import { lireReglage } from '../../reglages';
import { lireSection, ecrireSection } from '../reglages-studio';
import { HEURES_DEFAUT, type Heures } from './heures';
import { langueDe, lieuDe } from './pays';

// - numero : un numéro Twilio, qui reçoit les réponses ;
// - nom : un nom alphanumérique, qui n'en reçoit pas : la désinscription passe par un lien ;
// - service : un Messaging Service ; `reponses` dit si ses expéditeurs reçoivent les réponses.
export interface ExpediteurSms { mode: 'numero' | 'nom' | 'service'; numero: string; nom: string; service: string; reponses: boolean }
const DEFAUT: ExpediteurSms = { mode: 'numero', numero: '', nom: '', service: '', reponses: true };

export const lireExpediteurSms = () => lireSection<ExpediteurSms>('sms_expediteur', DEFAUT);
export const ecrireExpediteurSms = (e: ExpediteurSms) => ecrireSection('sms_expediteur', e);
export const expediteurRegle = (e: ExpediteurSms): string => ({ numero: e.numero, nom: e.nom, service: e.service })[e.mode];
export const recoitReponses = (e: ExpediteurSms): boolean => e.mode === 'numero' || (e.mode === 'service' && e.reponses);

export const lireHeures = () => lireSection<Heures>('sms_heures', HEURES_DEFAUT);
export const ecrireHeures = (h: Heures) => ecrireSection('sms_heures', h);

export interface Cles { sid: string; token: string }
export async function clesTwilio(): Promise<Cles | null> {
  const [sid, token] = await Promise.all([lireReglage('TWILIO_ACCOUNT_SID'), lireReglage('TWILIO_AUTH_TOKEN')]);
  return sid && token ? { sid, token } : null;
}
// Sans clés, hors production : les SMS s'écrivent dans .outbox/, comme les e-mails. Sur un site de démonstration, avec ou
// sans clés, ils sont notés envoyés sans partir.
export const boiteLocale = (): boolean => !EN_PROD || Boolean(process.env.MAIL_OUTBOX) || siteDemo();

// Ce qui manque pour envoyer un SMS, en une phrase ; null si tout est prêt.
export async function manqueSms(): Promise<string | null> {
  if (!(await clesTwilio())) return boiteLocale() ? null : 'Connect your Twilio account in SMS settings.';
  return expediteurRegle(await lireExpediteurSms()) ? null : 'Choose your sender in SMS settings.';
}

// La ligne de désinscription montrée dans l'éditeur : dans la langue du numéro d'envoi, par un lien si l'expéditeur ne
// reçoit pas de réponse. À l'envoi, la langue est celle du pays de chaque destinataire.
export async function mentionDuSite(): Promise<{ langue: 'en' | 'fr'; lien: string | null }> {
  const e = await lireExpediteurSms();
  return { langue: e.mode === 'numero' && e.numero.startsWith('+') ? langueDe(lieuDe(e.numero).pays) : 'en', lien: recoitReponses(e) ? null : `${siteUrl()}/e/s/xxxxxxxxx` };
}
