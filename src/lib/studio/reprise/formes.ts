// Ce que la reprise lit d'un compte, champ par champ, tel que la documentation de systeme.io le décrit. Une réponse qui n'a
// plus cette forme ne se devine pas : ce qu'elle disait manque peut-être ici, et l'aperçu puis le bilan le disent.
//
// t : un texte, v : un texte ou un nombre, d : une date, n : un nombre, b : oui ou non, i : un identifiant, l : une liste, o : un objet.
// « ? » : peut être vide ; « = » : ses seules valeurs.
import 'server-only';
import type { Contexte } from './base';
import { entier, estObj, ident, ouiNon, type Obj } from './api';
import { PARTIES } from './phrases';

const prix = (p: string) => ['id:i', 'name:t?', 'type:t=one_shot|subscription|limited_subscription', 'amount:n', 'currency:t', 'taxBehavior:t=exclusive|inclusive', 'recurringOptions:o?', 'recurringOptions.interval:t=day|week|month|year',
  'recurringOptions.intervalCount:n', 'recurringOptions.trialPeriod:n?', 'recurringOptions.trialInterval:t?=day|week|month|year', 'recurringOptions.limitOfPayments:n?'].map((c) => `${p}.${c}`).join(' ');
const ACCES = 'full_access|partial_access|dripping_content|partial_dripping_access';
const DE_CONTACT = 'id:i registeredAt:d unsubscribed:b bounced:b needsConfirmation:b', DE_MAIL = 'content:o content.subject:t content.previewText:t? content.editorType:t=classic|visual content.bodyHtml:t?';

const FORMES = {
  tag: ['tags', 'id:i name:t'],
  champ: ['fields', 'slug:t fieldName:t'],
  contact: ['contacts', `${DE_CONTACT} email:t? sourceURL:t? fields:l fields[]:o fields[].slug:t fields[].value:v? tags:l tags[]:o tags[].id:i tags[].name:t`],
  coursListe: ['courses', 'id:i name:t'],
  cours: ['courses', 'active:b name:t description:t? locale:t? image:o? image.url:t issueCertificateUponCompletion:b emailRemindersEnabled:b embeddedCode:t? coursePublicUrl:t? salesFunnelStepId:i?'],
  module: ['courses', 'id:i name:t position:n lectures:l lectures[]:o lectures[].id:i lectures[].name:t lectures[].active:b lectures[].position:n lectures[].delayBeforePreviousLecture:n?'],
  inscription: ['enrollments', `id:i contact:o ${DE_CONTACT.split(' ').map((c) => `contact.${c}`).join(' ')} contact.email:t course:o course.id:i accessType:t=${ACCES} active:b`],
  communaute: ['communities', 'id:i name:t imagePath:t? communityPublicUrl:t?'],
  membre: ['members', 'id:i community:o community.id:i contact:o contact.id:i'],
  fichier: ['files', 'id:i name:t source:t url:t'],
  produit: ['products', 'id:i name:t'],
  numerique: ['products', `name:t source:t confirmationEmailId:i? resources:l resources[]:o resources[].type:t resources[].value:v? resources[].courseId:i? resources[].enrollmentAccessType:t?=${ACCES} resources[].expirationPeriod:n? resources[].accessFrom:t? resources[].modules:l? resources[].dataFileId:i? pricePlans:l pricePlans[]:o ${prix('pricePlans[]')}`],
  physique: ['products', `name:t description:t? currency:t price:n limitStock:b stock:n? images:l images[]:i pricePlan:o ${prix('pricePlan')} productVariants:l productVariants[]:o productVariants[].id:i productVariants[].price:n? productVariants[].stock:n? productVariants[].imageId:i? productVariants[].pricePlan:o? ${prix('productVariants[].pricePlan')} productVariants[].productOptionValues:l productVariants[].productOptionValues[].value:t`],
  prix: ['products', 'id:i name:t? category:t=digital|physical|whitelabel'],
  code: ['coupons', 'id:i code:t innerName:t? discountAmount:n discountType:t=fixed|percent expirationDate:d? limitOfUse:n? active:b'],
  tunnel: ['funnels', 'id:i name:t? isActive:b?'],
  etape: ['funnels', 'id:i name:t? type:t? url:t? position:n? offerId:i?'],
  offre: ['pages', 'digitalProductId:i? physicalProductId:i? bumps:l bumps[]:i coupons:l coupons[]:i saleLimit:n? saleSettings:o? saleSettings.paymentMethods:l'],
  campagne: ['campaigns', 'id:i name:t'],
  mailListe: ['campaigns', 'id:i content:o content.subject:t state:o state.position:n?'],
  mail: ['campaigns', `${DE_MAIL} state:o state.isActive:b state.position:n? activation:o? activation.delay:o? activation.delay.value:n activation.delay.unit:t=minute|hour|day activation.sendAtLocalTime:t? activation.skipWeekdays:l`],
  lettreListe: ['newsletters', 'id:i content:o content.subject:t state:o state.isSent:b'],
  lettre: ['newsletters', DE_MAIL],
  public: ['newsletters', 'id:i'],
  date: ['newsletters', 'scheduledAt:d?'],
  regleListe: ['rules', 'id:i'],
  regle: ['rules', 'state:o state.isActive:b triggers:l triggers[]:o triggers[].type:t triggers[].details:o actions:l actions[]:o actions[].type:t actions[].details:o'],
  message: ['rules', DE_MAIL],
} as const satisfies Record<string, readonly [keyof typeof PARTIES, string]>;
export type Forme = keyof typeof FORMES;

interface Champ { pas: string[]; nom: string; type: string; vide: boolean; valeurs: string[] | null }
const CHAMPS = Object.fromEntries(Object.entries(FORMES).map(([forme, [, ecrit]]) => [forme, ecrit.split(' ').map((c): Champ => {
  const [, nom, type, vide, valeurs] = /^([^:]+):([a-z])(\?)?(?:=(.+))?$/.exec(c)!;
  return { pas: nom.replace(/\[\]/g, '.[]').split('.').filter(Boolean), nom, type, vide: Boolean(vide), valeurs: valeurs?.split('|') ?? null };
})])) as Record<Forme, Champ[]>;

// Comment un champ s'est présenté ; VIDE : écrit, et sans valeur.
const VUE = 1, ABSENTE = 2, AUTRE = 4, VIDE = 8;
function juger(c: Champ, v: unknown): number {
  if (v === undefined) return ABSENTE;
  if (v === null) return c.vide ? VIDE : AUTRE;
  const va = c.type === 't' ? typeof v === 'string' && (!c.valeurs || c.valeurs.includes(v)) : c.type === 'v' ? typeof v === 'string' || typeof v === 'number' : c.type === 'd' ? typeof v === 'string' && Number.isFinite(Date.parse(v)) : c.type === 'n' ? typeof v === 'number' || entier(v) !== null
    : c.type === 'b' ? ouiNon(v) !== null : c.type === 'i' ? ident(v) !== null : c.type === 'l' ? Array.isArray(v) : estObj(v);
  return va ? VUE : AUTRE;
}
function voir(c: Champ, v: unknown, n: number): number {
  if (n === c.pas.length) return juger(c, v);
  // Ce qui contient le champ n'est pas là : c'est de lui qu'on parle, pas du champ.
  if (c.pas[n] === '[]') return Array.isArray(v) ? v.reduce<number>((a, e) => a | voir(c, e, n + 1), 0) : 0;
  return estObj(v) ? voir(c, v[c.pas[n]], n + 1) : 0;
}

/** Compare une réponse à la forme attendue, et retient ce qui s'en écarte. */
export function verifier(x: Pick<Contexte, 'c'>, forme: Forme, reponses: Obj | Obj[]): void {
  const vu = (x.c.formes ??= {});
  for (const o of Array.isArray(reponses) ? reponses : [reponses]) for (const c of CHAMPS[forme]) { const r = voir(c, o, 0); if (r) vu[`${forme}:${c.nom}`] = (vu[`${forme}:${c.nom}`] ?? 0) | r; }
}

/** Ce qui ne s'est pas présenté comme attendu : une valeur d'un autre genre, ou un champ jamais vu. Une API peut taire ses
 *  champs vides : l'absence d'un champ qui a le droit de l'être ne compte que si la même réponse en écrit d'autres vides. */
export function ecarts(vu: Record<string, number> = {}): string[] {
  const formeDe = (cle: string) => cle.slice(0, cle.indexOf(':')) as Forme;
  const ecritVide = new Set(Object.entries(vu).flatMap(([c, n]) => (n & VIDE ? [formeDe(c)] : [])));
  const peutManquer = (cle: string) => !ecritVide.has(formeDe(cle)) && CHAMPS[formeDe(cle)].some((c) => c.vide && cle.endsWith(`:${c.nom}`));
  return Object.entries(vu).filter(([c, n]) => n & AUTRE || (n === ABSENTE && !peutManquer(c))).map(([c]) => c);
}
// Un mot trop court pour se comprendre seul prend celui de ce qui le porte : « tags[].id » se dit « tag id ».
const COURTS = new Set(['id', 'name', 'value', 'type', 'url', 'slug', 'price', 'details']);
const enMots = (chemin: string): string => {
  const pas = chemin.split('.').map((p) => (p.endsWith('[]') ? p.slice(0, -2).replace(/s$/, '') : p)), dernier = pas.pop()!;
  return (COURTS.has(dernier) && pas.length ? `${pas.pop()} ${dernier}` : dernier).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
};
/** En clair, une partie du compte à la fois : « Contacts (unsubscribed, tag id) ». */
export function direEcarts(liste: string[] = []): string[] {
  const parties = new Map<string, Set<string>>();
  for (const e of liste) {
    const [forme, chemin] = e.split(':'), f = Object.prototype.hasOwnProperty.call(FORMES, forme) ? FORMES[forme as Forme] : null;
    if (!f) continue;
    parties.set(PARTIES[f[0]], (parties.get(PARTIES[f[0]]) ?? new Set()).add(enMots(chemin)));
  }
  return [...parties].map(([p, mots]) => `${p} (${[...mots].join(', ')})`);
}
