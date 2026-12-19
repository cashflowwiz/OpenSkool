'use client';
// Le type d'un champ personnalisé ; les choix ne se demandent que pour une liste.
import { useState } from 'react';

const TYPES = [['text', 'Text'], ['number', 'Number'], ['date', 'Date'], ['select', 'List of choices'], ['checkbox', 'Checkbox']];

export default function ChampType() {
  const [type, setType] = useState('text');
  return (
    <>
      <label className="champ"><span>Type</span><select className="select" name="type" value={type} onChange={(e) => setType(e.target.value)}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      {type === 'select' ? <label className="champ"><span>Choices</span><textarea className="textarea" name="options" placeholder="One per line" required /></label> : null}
    </>
  );
}
