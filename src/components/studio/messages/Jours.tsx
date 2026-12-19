// Les jours de la semaine, en cases à cocher serrées.
const JOURS: [number, string, string][] = [[1, 'Mon', 'Monday'], [2, 'Tue', 'Tuesday'], [3, 'Wed', 'Wednesday'], [4, 'Thu', 'Thursday'], [5, 'Fri', 'Friday'], [6, 'Sat', 'Saturday'], [0, 'Sun', 'Sunday']];

export default function Jours({ choisis }: { choisis: number[] }) {
  return <div className="choix-tags">{JOURS.map(([n, court, long]) => <label key={n} className="choix-tag"><input type="checkbox" name="jour" value={n} defaultChecked={choisis.includes(n)} aria-label={long} />{court}</label>)}</div>;
}
