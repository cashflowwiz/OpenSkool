'use client';
// Les champs partagés des réglages d'une étape : choisir dans une liste (tags, offres…), choisir un événement et son filtre.
import { createContext, useContext, useState, useTransition } from 'react';
import Link from 'next/link';
import { aplatir } from '@/lib/studio/automatisations/arbre';
import { CHAMPS_DE_BASE, DECLENCHEURS, FAMILLES, filtresDe, type Choix, type CleFiltre, type Declencheur, type Etape, type TypeDeclencheur } from '@/lib/studio/automatisations/modele';
import { nomEmail } from '@/lib/studio/automatisations/phrases';
import { creerTag } from '@/app/studio/automatisations/actions';

// Les choix possibles, et de quoi y ajouter un tag créé sans quitter l'éditeur.
export const Donnees = createContext<{ choix: Choix; ajouterTag: (t: { id: string; name: string }) => void; etapes: Etape[]; fuseau: string } | null>(null);
export const useDonnees = () => useContext(Donnees)!;

interface Option { id: string; nom: string }
export function Liste({ label, valeur, options, vide, changer, creer }: {
  label: string; valeur: string | null | undefined; options: Option[];
  /** Le premier choix : « Any tag », ou « Choose a tag… » quand il en faut un. */
  vide: string; changer: (id: string | null) => void;
  /** Où en créer un quand la liste est vide. */
  creer?: { href: string; texte: string };
}) {
  const perdu = valeur && !options.some((o) => o.id === valeur);
  return (
    <label className="champ"><span>{label}</span>
      <select className="select" value={valeur ?? ''} onChange={(e) => changer(e.target.value || null)}>
        <option value="">{vide}</option>
        {perdu ? <option value={valeur}>(deleted)</option> : null}
        {options.map((o) => <option key={o.id} value={o.id}>{o.nom}</option>)}
      </select>
      {!options.length && creer ? <small>None yet. <Link className="lien" href={creer.href}>{creer.texte}</Link></small> : null}
    </label>
  );
}

export function ListeTags({ valeur, changer, vide = 'Choose a tag…' }: { valeur: string | null | undefined; changer: (id: string | null) => void; vide?: string }) {
  const { choix, ajouterTag } = useDonnees();
  const [nouveau, setNouveau] = useState<string | null>(null);
  const [erreur, setErreur] = useState('');
  const [enCours, lancer] = useTransition();
  const creer = () => lancer(async () => {
    const r = await creerTag(nouveau ?? '');
    if ('erreur' in r) { setErreur(r.erreur); return; }
    ajouterTag(r.tag); changer(r.tag.id); setNouveau(null); setErreur('');
  });
  return (
    <div className="auto-tags">
      <Liste label="Tag" valeur={valeur} options={choix.tags.map((t) => ({ id: t.id, nom: t.name }))} vide={vide} changer={changer} />
      {nouveau === null ? <button type="button" className="btn sm" onClick={() => setNouveau('')}>New tag</button> : (
        <div className="ligne serre">
          <input className="input" aria-label="Name of the new tag" placeholder="Customer" maxLength={60} autoFocus value={nouveau} onChange={(e) => setNouveau(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); creer(); } if (e.key === 'Escape') { e.stopPropagation(); setNouveau(null); } }} />
          <button type="button" className="btn" disabled={enCours || !nouveau.trim()} onClick={creer}>Create</button>
        </div>
      )}
      {erreur ? <p className="message erreur" role="alert">{erreur}</p> : null}
    </div>
  );
}

export const optionsOffres = (c: Choix, garder?: string | null): Option[] => c.offres.filter((o) => !o.archive || o.id === garder).map((o) => ({ id: o.id, nom: o.archive ? `${o.name} (archived)` : o.name }));
export const optionsChamps = (c: Choix): Option[] => [...CHAMPS_DE_BASE.map((x) => ({ id: x.key, nom: x.label })), ...c.champs.map((x) => ({ id: x.key, nom: x.label }))];
// Deux e-mails au même objet se distinguent par leur rang.
export function optionsEmails(etapes: Etape[]): Option[] {
  const noms = aplatir(etapes).filter((e) => e.type === 'send_email').map((e) => ({ id: e.id, nom: nomEmail(etapes, e.id) }));
  return noms.map((o, i) => ({ id: o.id, nom: noms.some((x) => x.id !== o.id && x.nom === o.nom) ? `${o.nom} (email ${i + 1})` : o.nom }));
}

// Un événement du catalogue, rangé par famille, et ses filtres. `dansLeFil` : une attente ou un objectif peut viser un
// e-mail du fil ; un déclencheur non, l'automatisation n'a encore rien envoyé.
export function ChampsEvenement({ valeur, changer, dansLeFil = false, label = 'Event' }: { valeur: Declencheur | null; changer: (d: Declencheur) => void; dansLeFil?: boolean; label?: string }) {
  const { choix, etapes } = useDonnees();
  const f = valeur?.filter ?? {};
  const poser = (k: CleFiltre, v: string | null, effacer: CleFiltre[] = []) => {
    const suite = { ...f };
    for (const x of [k, ...effacer]) delete suite[x];
    if (v) suite[k] = v;
    changer({ type: valeur!.type, filter: suite });
  };
  const filtre = (k: CleFiltre) => {
    switch (k) {
      case 'tag_id': return <ListeTags key={k} valeur={f.tag_id} vide="Any tag" changer={(v) => poser(k, v)} />;
      case 'offer_id': return <Liste key={k} label="Offer" valeur={f.offer_id} options={optionsOffres(choix, f.offer_id)} vide="Any offer" changer={(v) => poser(k, v)} />;
      case 'funnel_id': return <Liste key={k} label="Funnel" valeur={f.funnel_id} options={choix.tunnels.map((t) => ({ id: t.id, nom: t.name }))} vide="Any funnel" changer={(v) => poser(k, v, ['step_id'])} />;
      case 'step_id': return f.funnel_id ? <Liste key={k} label="Page" valeur={f.step_id} options={choix.pages.filter((p) => p.funnel_id === f.funnel_id).map((p) => ({ id: p.id, nom: p.name }))} vide="Any page" changer={(v) => poser(k, v)} /> : null;
      case 'course_id': return <Liste key={k} label="Course" valeur={f.course_id} options={choix.cours.map((c) => ({ id: c.id, nom: c.title }))} vide="Any course" changer={(v) => poser(k, v, ['lesson_id'])} />;
      case 'lesson_id': return f.course_id ? <Liste key={k} label="Lesson" valeur={f.lesson_id} options={choix.lecons.filter((l) => l.course_id === f.course_id).map((l) => ({ id: l.id, nom: l.title }))} vide="Any lesson" changer={(v) => poser(k, v)} /> : null;
      case 'sequence_id': return <Liste key={k} label="Sequence" valeur={f.sequence_id} options={choix.sequences.map((s) => ({ id: s.id, nom: s.name }))} vide="Any sequence" changer={(v) => poser(k, v)} />;
      case 'field': return <Liste key={k} label="Field" valeur={f.field} options={optionsChamps(choix)} vide="Any field" changer={(v) => poser(k, v)} />;
      case 'kind': return f.email_step ? null : <Liste key={k} label="Sent by" valeur={f.kind} options={[{ id: 'broadcast', nom: 'A newsletter' }, { id: 'sequence', nom: 'A sequence' }, { id: 'automation', nom: 'An automation' }]} vide="Any email" changer={(v) => poser(k, v)} />;
      case 'email_step': return dansLeFil ? <Liste key={k} label="Email from this automation" valeur={f.email_step} options={optionsEmails(etapes)} vide="Any email" changer={(v) => poser(k, v, ['kind'])} /> : null;
      case 'url': return <label key={k} className="champ"><span>Link contains</span><input className="input" maxLength={300} placeholder="Any link" value={f.url ?? ''} onChange={(e) => poser(k, e.target.value)} /></label>;
      case 'text': return <label key={k} className="champ"><span>Message contains</span><input className="input" maxLength={300} placeholder="Any message" value={f.text ?? ''} onChange={(e) => poser(k, e.target.value)} /></label>;
    }
  };
  return (
    <>
      <label className="champ"><span>{label}</span>
        <select className="select" value={valeur?.type ?? ''} onChange={(e) => { if (e.target.value) changer({ type: e.target.value as TypeDeclencheur, filter: {} }); }}>
          {valeur ? null : <option value="">Choose…</option>}
          {FAMILLES.map((fam) => (
            <optgroup key={fam} label={fam}>
              {(Object.keys(DECLENCHEURS) as TypeDeclencheur[]).filter((t) => DECLENCHEURS[t].famille === fam).map((t) => <option key={t} value={t}>{DECLENCHEURS[t].label}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      {valeur ? filtresDe(valeur.type).map(filtre) : null}
    </>
  );
}
