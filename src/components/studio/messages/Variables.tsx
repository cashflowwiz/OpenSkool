'use client';
// Le menu des variables : le prénom du destinataire, son e-mail, ou un champ personnalisé.
export interface Variable { key: string; label: string }
const DE_BASE: [string, string][] = [['{{first_name|there}}', 'First name'], ['{{last_name}}', 'Last name'], ['{{email}}', 'Email'], ['{{phone}}', 'Phone']];

export default function Variables({ champs, choisir }: { champs: Variable[]; choisir: (v: string) => void }) {
  return (
    <select className="select redac-variables" aria-label="Insert contact details" value="" onChange={(e) => { e.stopPropagation(); if (e.target.value) choisir(e.target.value); }}>
      <option value="">Insert contact details</option>
      {DE_BASE.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      {champs.map((c) => <option key={c.key} value={`{{${c.key}}}`}>{c.label}</option>)}
    </select>
  );
}
