// Les écritures chez Stripe pour les ventes du studio. Les lectures passent par stripeApi (src/lib/paiements/stripe.ts) ;
// celles-ci ont en plus ce qu'un débit exige : une clé d'idempotence, le motif exact d'un refus, et un délai assez long
// pour qu'une banque réponde. Même version d'API (STRIPE_VERSION), même clé.
import 'server-only';
import { STRIPE_VERSION } from '../../../paiements/stripe';
import { lireReglage } from '../../../reglages';

export type Obj = Record<string, unknown>;
export const estObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
export const txt = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
export const nb = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
export const idDe = (v: unknown): string | null => txt(v) ?? (estObj(v) ? txt(v.id) : null);
export const dateUnix = (v: unknown): Date | null => { const n = nb(v); return n === null ? null : new Date(n * 1000); };
export const unix = (d: Date): string => String(Math.floor(d.getTime() / 1000));
export const liste = (v: unknown): Obj[] => (estObj(v) && Array.isArray(v.data) ? v.data.filter(estObj) : []);

export class ErreurStripe extends Error {
  constructor(public statut: number, public chemin: string, public code: string | null, public refus: string | null, detail: string | null, public intention: string | null) {
    super(`Stripe ${statut} on ${chemin}: ${code ?? 'error'}${detail ? ` (${detail})` : ''}`);
  }
}

export async function ecrireStripe(chemin: string, corps: Record<string, string> = {}, opts: { idempotence?: string; methode?: 'POST' | 'DELETE' } = {}): Promise<Obj> {
  const cle = await lireReglage('STRIPE_SECRET_KEY');
  if (!cle) throw new Error('Stripe key missing.');
  const methode = opts.methode ?? 'POST';
  const r = await fetch(`https://api.stripe.com/v1${chemin}`, {
    method: methode,
    headers: {
      Authorization: `Bearer ${cle}`,
      'Stripe-Version': STRIPE_VERSION,
      ...(methode === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      ...(opts.idempotence ? { 'Idempotency-Key': opts.idempotence } : {}),
    },
    body: methode === 'POST' ? new URLSearchParams(corps).toString() : undefined,
    signal: AbortSignal.timeout(40_000),
    cache: 'no-store',
  });
  const j = (await r.json().catch(() => null)) as unknown;
  if (!r.ok || !estObj(j)) {
    const e = estObj(j) && estObj(j.error) ? j.error : {};
    throw new ErreurStripe(r.status, chemin, txt(e.code) ?? txt(e.type), txt(e.decline_code), txt(e.message)?.slice(0, 200) ?? null, idDe(e.payment_intent));
  }
  return j;
}

// Le motif d'un refus, dit simplement. Les motifs sensibles (carte volée, fraude) restent vagues, comme Stripe le demande.
export function direRefus(e: ErreurStripe): string {
  const motif = e.refus ?? e.code;
  if (motif === 'insufficient_funds') return 'Your card has insufficient funds. Try another card.';
  if (motif === 'expired_card') return 'Your card has expired. Try another card.';
  if (motif === 'card_velocity_exceeded' || motif === 'withdrawal_count_limit_exceeded') return 'Your card has reached its limit. Try another card.';
  if (motif === 'amount_too_small') return 'This amount is too small to be paid by card.';
  return 'Your card was declined. Try another card, or contact your bank.';
}
