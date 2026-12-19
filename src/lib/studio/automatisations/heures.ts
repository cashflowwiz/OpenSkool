// Les dates des attentes, dans le fuseau du site (TIMEZONE).

// L'écart entre le fuseau et UTC à cet instant, en millisecondes (heure d'été comprise).
function ecart(t: number, tz: string): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    .formatToParts(new Date(t)).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(t / 1000) * 1000;
}

// « 2027-01-31T09:00 » dans le fuseau du site, en date absolue.
export function versUtc(local: string, tz: string): Date {
  const voulu = Date.parse(`${local}:00Z`);
  const premier = voulu - ecart(voulu, tz);
  return new Date(voulu - ecart(premier, tz));
}

// Le prochain de ces jours (0 = dimanche) à cette heure, strictement après maintenant.
export function prochainCreneau(jours: number[], heure: string, tz: string, maintenant = new Date()): Date | null {
  if (!jours.length) return null;
  const local = maintenant.getTime() + ecart(maintenant.getTime(), tz);
  for (let n = 0; n <= 7; n++) {
    const jour = new Date(local + n * 86400e3);
    if (!jours.includes(jour.getUTCDay())) continue;
    const t = versUtc(`${jour.toISOString().slice(0, 10)}T${heure}`, tz);
    if (t > maintenant) return t;
  }
  return null;
}
