// Ce que le site ouvre : l'espace membre seul, ou tout le studio avec lui. Partagé par l'installation et les réglages.
import type { Outils } from '@/lib/outils';

const CHOIX: [Outils, string, string][] = [
  ['communaute', 'Courses and community', 'A members area: lessons, a feed, private messages and a leaderboard.'],
  ['tout', 'Everything', 'Funnels, offers, emails, texts, automations and affiliates, with the members area.'],
];

export default function ChoixOutils({ actuel, label }: { actuel: Outils; label: string }) {
  return (
    <div className="choix-cartes" role="radiogroup" aria-label={label}>
      {CHOIX.map(([v, titre, phrase]) => (
        <label key={v}><input type="radio" name="outils" value={v} defaultChecked={v === actuel} /><span><b>{titre}</b><small>{phrase}</small></span></label>
      ))}
    </div>
  );
}
