// L'inscription par le formulaire d'une page de tunnel. Tout se relit en base : le formulaire envoyé ne dit que ce que le
// visiteur a écrit ; les champs demandés, les textes d'accord, les tags, la séquence et la suite viennent de l'étape.
import 'server-only';
import { q, one } from '../../db';
import { empreinte, limiter, normaliserEmail } from '../../securite';
import { siteUrl } from '../../config';
import {
  ajouterTag, changerStatutEmail, changerStatutSms, contactParEmail, contactParId, enregistrerContact,
  type Contact, type PreuveAccord, type Provenance,
} from '../contacts';
import { champsPersonnalises, lireValeur } from '../contacts-outils/champs';
import { emettre } from '../evenements';
import { inscrireSequence } from '../messages/sequences';
import { adresseSure, estUuid, pagePourRendu, trouverBloc, type BlocInscription } from './pages';
import { cheminEtape, etapeSuivante } from './parcours';
import { normaliserTelephone } from '../telephone';
import { PAYS } from './pays';
import type { ReglagesEtape } from './etapes';
import type { Saisie } from './visiteur';

/** Le champ piège : caché à l'écran, rempli par les robots. */
export const PIEGE = 'confirm_details';

export interface EntreeInscription {
  etapeId: string;
  blocId: string;
  /** Les champs du formulaire, tels que reçus. */
  valeurs: Record<string, string>;
  ip: string;
  userAgent: string | null;
  touch: Provenance | null;
  affiliateId: string | null;
  /** Un administrateur peut essayer une page pas encore publiée. */
  admin?: boolean;
}
export type Suite = { type: 'adresse'; adresse: string } | { type: 'message'; message: string };
export type Inscription =
  | { ok: true; suite: Suite; contact: Contact | null; saisie: Saisie | null }
  | { ok: false; erreur: string };

const refus = (erreur: string): Inscription => ({ ok: false, erreur });

async function suiteDe(etapeId: string, r: ReglagesEtape, essai: boolean): Promise<Suite> {
  if (r.after_optin === 'url') { const u = adresseSure(r.redirect_url); if (u) return { type: 'adresse', adresse: u }; }
  if (r.after_optin === 'message' && r.message) return { type: 'message', message: r.message };
  const suivante = await etapeSuivante(etapeId, undefined, essai);
  return suivante ? { type: 'adresse', adresse: suivante } : { type: 'message', message: r.message || 'Thank you, you’re signed up.' };
}

// Le texte d'accord que le visiteur avait sous les yeux : celui d'aujourd'hui, ou celui d'une version récente de la page
// s'il l'a changée depuis. Un texte que la page n'a jamais porté ne prouve rien : null.
async function texteMontre(etapeId: string, bloc: BlocInscription, cle: 'note' | 'sms_text', recu: string | undefined): Promise<string | null> {
  if (recu === undefined || recu === bloc[cle]) return bloc[cle];
  const anciennes = await q<{ page: unknown }>(`select page from page_revisions where step_id = $1 order by id desc limit 20`, [etapeId]);
  return anciennes.some((v) => { const b = trouverBloc(pagePourRendu(v.page), bloc.id); return b?.type === 'optin' && b[cle] === recu; }) ? recu : null;
}

export async function inscrire(e: EntreeInscription): Promise<Inscription> {
  if (!estUuid(e.etapeId)) return refus('This page is no longer available.');
  const etape = await one<{ id: string; name: string; slug: string; settings: ReglagesEtape; page: unknown; published: boolean; funnel_id: string; tunnel: string; tunnel_slug: string }>(
    `select s.id, s.name, s.slug, s.settings, s.page, s.published, f.id as funnel_id, f.name as tunnel, f.slug as tunnel_slug
     from funnel_steps s join funnels f on f.id = s.funnel_id where s.id = $1 and f.archived_at is null`, [e.etapeId]);
  if (!etape || (!etape.published && !e.admin)) return refus('This page is no longer available.');
  const bloc = trouverBloc(pagePourRendu(etape.page), e.blocId);
  if (bloc?.type !== 'optin') return refus('This page has changed. Reload it and try again.');
  const r = etape.settings ?? {};

  // Un robot reçoit la même réponse qu'un inscrit, et rien n'est gardé.
  if (e.valeurs[PIEGE]) return { ok: true, suite: await suiteDe(etape.id, r, !etape.published), contact: null, saisie: null };
  if (!(await limiter(`inscription-ip:${e.ip}`, 30, 600))) return refus('Too many attempts. Try again in a few minutes.');

  // ── Ce que le visiteur a écrit ──
  const lire = (nom: string) => (e.valeurs[`f_${nom}`] ?? '').trim().slice(0, 500);
  const perso = bloc.fields.some((c) => c.name.startsWith('custom:')) ? await champsPersonnalises() : [];
  const email = normaliserEmail(lire('email'));
  if (!email) return refus('Enter a valid email address.');
  let phone: string | null = null;
  const saisie: Saisie = {};
  const fields: Record<string, unknown> = {};
  for (const c of bloc.fields) {
    if (c.name === 'email') continue;
    if (c.name.startsWith('custom:')) {
      const champ = perso.find((p) => p.key === c.name.slice(7));
      if (!champ) continue; // supprimé des réglages depuis : la page ne le montre plus
      const v = lireValeur(champ, e.valeurs[`f_${c.name}`]);
      if (v === undefined) return refus(`Check this field: ${c.label || champ.label}.`);
      if (c.required && (v === null || v === false)) return refus(`Fill in this field: ${c.label || champ.label}.`);
      if (v !== null) fields[champ.key] = v;
      continue;
    }
    const v = lire(c.name);
    if (!v) { if (c.required) return refus(`Fill in this field: ${c.label}.`); continue; }
    if (c.name === 'phone') {
      const pays = PAYS.find((p) => p.code === e.valeurs.f_phone_country)?.code;
      if (!pays && !/^(\+|00)/.test(v)) return refus('Choose the country of your phone number.');
      phone = normaliserTelephone(v, pays);
      if (!phone) return refus('Enter a valid phone number.');
      saisie.phone = phone;
    } else if (c.name === 'first_name' || c.name === 'last_name') saisie[c.name] = v.slice(0, 80);
  }
  const telephoneDemande = bloc.fields.some((c) => c.name === 'phone');
  const accordSms = telephoneDemande && !!bloc.sms_text && e.valeurs.sms_ok === 'on';
  if (accordSms && !phone) return refus('Add your phone number to receive text messages.');
  const texteSms = accordSms ? await texteMontre(etape.id, bloc, 'sms_text', e.valeurs.sms_montre) : null;
  if (accordSms && !texteSms) return refus('This page has changed. Reload it and try again.');
  if (!(await limiter(`inscription-email:${email}`, 10, 600))) return refus('Too many attempts. Try again in a few minutes.');

  // ── Le contact ──
  const avant = await contactParEmail(email);
  const url = `${siteUrl()}${cheminEtape(etape.tunnel_slug, etape.slug)}`;
  const source = `${etape.tunnel}, ${etape.name}`.slice(0, 120);
  const { contact, cree } = await enregistrerContact({
    email, phone, first_name: saisie.first_name, last_name: saisie.last_name, fields, source, source_url: url,
    touch: e.touch, affiliate_id: e.affiliateId, unconfirmed: r.double_optin === true,
  });
  const preuve = (wording: string | null): PreuveAccord => ({ wording, source, ip: e.ip, user_agent: e.userAgent, url });

  // Le même envoi rejoué (double clic, page rechargée) : le contact est à jour, rien ne repart.
  const premier = await limiter(`inscription-rejeu:${contact.id}:${etape.id}`, 1, 60);

  // L'accord e-mail. Adresse en erreur ou plainte pour spam : le statut ne se lève pas d'un formulaire.
  const texteEmail = (await texteMontre(etape.id, bloc, 'note', e.valeurs.note_montree)) || bloc.button || null;
  const statut = avant?.email_status;
  // Un désinscrit qui se réinscrit lui-même redevient actif. Si l'étape demande une confirmation et que son adresse n'a
  // jamais été confirmée, c'est le lien reçu par e-mail qui le rendra actif : un tiers ne peut pas le faire à sa place.
  const reactive = statut === 'unsubscribed' && !(r.double_optin && !avant!.confirmed_at);
  if (reactive) await changerStatutEmail(contact.id, 'active', preuve(texteEmail)); // garde aussi la preuve
  else if (statut === 'unsubscribed') await q(`update contacts set email_status = 'unconfirmed', updated_at = now() where id = $1`, [contact.id]);
  else if (statut === 'unconfirmed' && !r.double_optin) {
    // Une autre étape attendait sa confirmation ; celle-ci ne la demande pas : son inscription ici suffit.
    await q(`update contacts set email_status = 'active', updated_at = now() where id = $1`, [contact.id]);
  }
  if (premier && !reactive) {
    await q(`insert into consents (contact_id, channel, status, wording, source, ip_hash, user_agent, url) values ($1,'email','opted_in',$2,$3,$4,$5,$6)`,
      [contact.id, texteEmail?.slice(0, 1000) ?? null, source, empreinte(e.ip), e.userAgent?.slice(0, 300) ?? null, url.slice(0, 300)]);
  }
  if (accordSms) await changerStatutSms(contact.id, 'opted_in', preuve(texteSms));

  // ── Ce qui part ensuite ──
  const final = (await contactParId(contact.id)) ?? contact;
  if (premier) {
    const attente = r.double_optin === true && final.email_status === 'unconfirmed';
    for (const id of (r.tags ?? []).filter(estUuid)) await ajouterTag(contact.id, { id });
    // En attente de confirmation, la séquence voyage avec l'événement : le module Messages la lance au clic.
    await emettre(contact.id, 'form.submitted', {
      funnel_id: etape.funnel_id, step_id: etape.id, funnel: etape.tunnel, step: etape.name,
      ...(attente ? { double_optin: true, ...(r.sequence ? { sequence: r.sequence } : {}) } : {}),
    });
    if (r.sequence && !attente) await inscrireSequence(contact.id, r.sequence);
  }
  return { ok: true, suite: await suiteDe(etape.id, r, !etape.published), contact: final, saisie: cree ? null : saisie };
}
