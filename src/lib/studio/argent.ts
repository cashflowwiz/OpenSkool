// Les montants du studio sont en centimes entiers (amount_cents) : jamais de virgule flottante sur de l'argent.
export function enCentimes(v: unknown): number | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const s = String(v).trim().replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [e, d = ''] = s.split('.');
  return Number(e) * 100 + Number(d.padEnd(2, '0'));
}

// Un montant pour l'affichage : « $49 » ou « $49.50 », jamais « $49.00 ».
export function montant(cents: number, devise = 'USD'): string {
  const entier = cents % 100 === 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency', currency: devise,
    minimumFractionDigits: entier ? 0 : 2, maximumFractionDigits: entier ? 0 : 2,
  }).format(cents / 100);
}

// Le rythme d'un prix, pour l'affichage : « /month », « every 3 months », « 3 payments of $97 ».
export function rythme(p: { type: string; interval: string | null; interval_count: number; installments: number | null; amount_cents: number; currency: string }): string {
  if (p.type === 'one_time' || !p.interval) return '';
  const unite = p.interval_count === 1 ? p.interval : `${p.interval_count} ${p.interval}s`;
  if (p.type === 'payment_plan') return `${p.installments} payments of ${montant(p.amount_cents, p.currency)}, every ${unite}`;
  return p.interval_count === 1 ? `/${p.interval}` : ` every ${unite}`;
}
