'use client';
// Le panneau de l'éditeur : les réglages du bloc choisi, un formulaire par genre de bloc. Rien ici n'enregistre :
// chaque frappe rend une page neuve à l'éditeur (`maj`), qui tient l'historique et le brouillon.
import { useId, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { lireVideo } from '@/lib/video';
import type { Champ } from '@/lib/studio/contacts-outils/champs';
import type { PrixAffiche } from '@/lib/studio/tunnels/etapes';
import { PAYS } from '@/lib/studio/tunnels/pays';
import { adresseSure, formuleVide, IMAGE_MIN, LIMITES, type Alignement, type Bloc, type BlocInscription, type ChampInscription, type Destination, type Formule, type StylePage } from '@/lib/studio/tunnels/pages';
import { deposerImage } from '@/app/studio/tunnels/actions';
import { Croix } from '@/components/icones';

export interface OutilsBloc {
  etapes: { id: string; nom: string; publiee: boolean }[];
  /** Où un bouton peut descendre dans la page. */
  parties: { id: string; nom: string }[];
  champs: Champ[];
  prix: PrixAffiche[];
  /** L'adresse des réglages de l'étape, et si un prix y est déjà choisi. */
  reglages: string;
  prixChoisi: boolean;
  /** Le tunnel a une durée d'offre par visiteur. */
  delai: boolean;
}
/** `cle` regroupe les frappes d'un même champ en un seul pas d'annulation. */
type Maj = (champs: Record<string, unknown>, cle?: string) => void;

// ── Champs ──────────────────────────────────────────────────────────────────────────────────────────────────
function Ligne({ label, valeur, change, max = 300, aide, type = 'text', placeholder }: { label: string; valeur: string; change: (v: string) => void; max?: number; aide?: ReactNode; type?: string; placeholder?: string }) {
  return <label className="champ"><span>{label}</span><input className="input" type={type} value={valeur} maxLength={max} placeholder={placeholder} onChange={(e) => change(e.target.value)} />{aide ? <small>{aide}</small> : null}</label>;
}
function Zone({ label, valeur, change, max = LIMITES.texte, lignes = 5, aide }: { label: string; valeur: string; change: (v: string) => void; max?: number; lignes?: number; aide?: ReactNode }) {
  return <label className="champ"><span>{label}</span><textarea className="textarea" rows={lignes} value={valeur} maxLength={max} onChange={(e) => change(e.target.value)} />{aide ? <small>{aide}</small> : null}</label>;
}
function Choix<T extends string | number>({ label, valeur, change, options }: { label: string; valeur: T; change: (v: T) => void; options: readonly (readonly [T, string])[] }) {
  return (
    <label className="champ"><span>{label}</span>
      <select className="select" value={String(valeur)} onChange={(e) => change(options.find(([v]) => String(v) === e.target.value)![0])}>
        {options.map(([v, nom]) => <option key={String(v)} value={String(v)}>{nom}</option>)}
      </select>
    </label>
  );
}
function Cases({ label, coche, change }: { label: string; coche: boolean; change: (v: boolean) => void }) {
  return <label className="case"><input type="checkbox" checked={coche} onChange={(e) => change(e.target.checked)} /><span>{label}</span></label>;
}
/** Un nombre borné ; pendant la frappe, le champ peut être vide. */
function Nombre({ label, valeur, change, min, max, suffixe }: { label: string; valeur: number; change: (v: number) => void; min: number; max: number; suffixe?: string }) {
  const [saisie, setSaisie] = useState<string | null>(null);
  return (
    <label className="champ"><span>{label}</span>
      <span className="ed-nombre">
        <input className="input" type="number" min={min} max={max} value={saisie ?? String(valeur)} onBlur={() => setSaisie(null)}
          onChange={(e) => { setSaisie(e.target.value); const n = Number(e.target.value); if (e.target.value !== '' && Number.isFinite(n)) change(Math.min(max, Math.max(min, Math.round(n)))); }} />
        {suffixe ? <em>{suffixe}</em> : null}
      </span>
    </label>
  );
}
function Couleur({ label, valeur, change, vide }: { label: string; valeur: string; change: (v: string) => void; vide?: string }) {
  const id = useId();
  const [saisie, setSaisie] = useState<string | null>(null);
  return (
    <div className="champ"><label htmlFor={id}><span>{label}</span></label>
      <div className="ed-couleur">
        <input type="color" aria-label={`${label}, color picker`} value={valeur || '#ffffff'} onChange={(e) => change(e.target.value)} />
        <input id={id} className="input" value={saisie ?? valeur} maxLength={7} placeholder={vide ?? '#111111'} onBlur={() => setSaisie(null)}
          onChange={(e) => { const s = e.target.value.trim(); setSaisie(s); const h = s.startsWith('#') ? s : `#${s}`; if (/^#[0-9a-f]{6}$/i.test(h)) change(h.toLowerCase()); }} />
        {vide && valeur ? <button type="button" className="btn discret sm" onClick={() => { setSaisie(null); change(''); }}>Remove</button> : null}
      </div>
    </div>
  );
}
const ALIGNER = [['left', 'Left'], ['center', 'Center'], ['right', 'Right']] as const;
const Aligner = ({ valeur, maj }: { valeur: Alignement; maj: Maj }) => <Choix label="Alignment" valeur={valeur} change={(align) => maj({ align })} options={ALIGNER} />;
const TAILLES = [['sm', 'Small'], ['md', 'Medium'], ['lg', 'Large']] as const;
const PRENOM = <>Write {'{{first_name|there}}'} to use the visitor’s first name.</>;

async function reduire(f: File): Promise<string> {
  const img = await createImageBitmap(f);
  const k = Math.min(1, 1920 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/webp', 0.84);
}
function ChampImage({ label, valeur, change }: { label: string; valeur: string; change: (url: string) => void }) {
  const entree = useRef<HTMLInputElement>(null);
  const [attend, setAttend] = useState(false);
  const [erreur, setErreur] = useState('');
  async function prendre(f: File | undefined) {
    setErreur('');
    if (!f) return;
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { setErreur('Use a JPEG, PNG or WebP image.'); return; }
    setAttend(true);
    try {
      const d = new FormData();
      d.set('image_fichier', await reduire(f));
      const r = await deposerImage(d);
      if ('url' in r) change(r.url); else setErreur(r.erreur);
    } catch { setErreur('This image wasn’t uploaded. Try again.'); }
    setAttend(false);
  }
  return (
    <div className="champ">
      <span>{label}</span>
      <input ref={entree} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { void prendre(e.target.files?.[0]); e.target.value = ''; }} />
      <div className="ed-rangee">
        <button type="button" className="btn sm" disabled={attend} onClick={() => entree.current?.click()}>{attend ? 'Uploading…' : valeur ? 'Change image' : 'Upload an image'}</button>
        {valeur ? <button type="button" className="btn discret sm" onClick={() => change('')}>Remove</button> : null}
      </div>
      <input className="input" aria-label={`${label}, address`} value={valeur} maxLength={1000} placeholder="or https://example.com/image.jpg" onChange={(e) => change(e.target.value)} />
      {erreur ? <small className="ed-erreur" role="alert">{erreur}</small> : null}
    </div>
  );
}

const MAUVAISE = <span className="ed-erreur">The address must start with https://</span>;
function Vers({ d, maj, cle, outils, label = 'Leads to' }: { d: Destination; maj: Maj; cle: string; outils: OutilsBloc; label?: string }) {
  return (
    <>
      <Choix label={label} valeur={d.action} change={(action) => maj({ action })} options={[['next', 'The next step'], ['step', 'A step of this funnel'], ['block', 'A part of this page'], ['url', 'An address']] as const} />
      {d.action === 'step' ? <ChoixEtape valeur={d.step} change={(step) => maj({ step })} outils={outils} /> : null}
      {d.action === 'block' ? <ChoixPartie valeur={d.block ?? ''} change={(block) => maj({ block })} outils={outils} /> : null}
      {d.action === 'url' ? <Ligne label="Address" type="url" max={1000} placeholder="https://example.com" valeur={d.url} change={(url) => maj({ url }, `${cle}:url`)} aide={d.url && !adresseSure(d.url) ? MAUVAISE : undefined} /> : null}
    </>
  );
}
function ChoixPartie({ valeur, change, outils }: { valeur: string; change: (v: string) => void; outils: OutilsBloc }) {
  return (
    <label className="champ"><span>Part</span>
      <select className="select" value={outils.parties.some((x) => x.id === valeur) ? valeur : ''} onChange={(e) => change(e.target.value)}>
        <option value="">Choose a part</option>
        {outils.parties.map((x) => <option key={x.id} value={x.id}>{x.nom}</option>)}
      </select>
    </label>
  );
}
function ChoixEtape({ valeur, change, outils }: { valeur: string; change: (v: string) => void; outils: OutilsBloc }) {
  return (
    <label className="champ"><span>Step</span>
      <select className="select" value={valeur} onChange={(e) => change(e.target.value)}>
        <option value="">Choose a step</option>
        {outils.etapes.map((e) => <option key={e.id} value={e.id}>{e.nom}{e.publiee ? '' : ' (not published)'}</option>)}
      </select>
    </label>
  );
}

const echanger = <T,>(l: T[], i: number, j: number): T[] => { const r = [...l]; [r[i], r[j]] = [r[j], r[i]]; return r; };
/** Les outils d'un élément de liste : monter, descendre, retirer. */
function Gestes<T>({ liste, i, change, nom, fixe }: { liste: T[]; i: number; change: (l: T[]) => void; nom: string; fixe?: boolean }) {
  return (
    <span className="ed-gestes">
      <span className="fleches">
        <button type="button" disabled={i === 0} onClick={() => change(echanger(liste, i, i - 1))} aria-label={`Move ${nom} up`}>↑</button>
        <button type="button" disabled={i === liste.length - 1} onClick={() => change(echanger(liste, i, i + 1))} aria-label={`Move ${nom} down`}>↓</button>
      </span>
      {fixe ? null : <button type="button" className="ed-retirer" onClick={() => change(liste.filter((_, j) => j !== i))} aria-label={`Remove ${nom}`}><Croix size={14} /></button>}
    </span>
  );
}

// ── Un panneau par genre de bloc ────────────────────────────────────────────────────────────────────────────
export default function ReglagesBloc({ b, maj, outils }: { b: Bloc; maj: Maj; outils: OutilsBloc }) {
  const ecrire = (k: string) => (v: string) => maj({ [k]: v }, `${b.id}:${k}`);
  switch (b.type) {
    case 'heading': return (
      <>
        <Zone label="Text" lignes={3} max={LIMITES.titre} valeur={b.text} change={ecrire('text')} aide={PRENOM} />
        <div className="grille-2">
          <Choix label="Size" valeur={b.size} change={(size) => maj({ size })} options={[...TAILLES, ['xl', 'Extra large']] as const} />
          <Aligner valeur={b.align} maj={maj} />
        </div>
        <Choix label="Level for search engines" valeur={b.level} change={(level) => maj({ level })} options={[[1, 'Main heading'], [2, 'Heading'], [3, 'Subheading']] as const} />
      </>
    );
    case 'text': return (
      <>
        <Zone label="Text" lignes={10} valeur={b.md} change={ecrire('md')} aide={<>**bold**, *italic*, [link](https://example.com), “- ” for a list. {PRENOM}</>} />
        <div className="grille-2"><Choix label="Size" valeur={b.size} change={(size) => maj({ size })} options={TAILLES} /><Aligner valeur={b.align} maj={maj} /></div>
        <Cases label="Softer color" coche={b.muted} change={(muted) => maj({ muted })} />
      </>
    );
    case 'image': return (
      <>
        <ChampImage label="Image" valeur={b.url} change={ecrire('url')} />
        <Ligne label="Description" valeur={b.alt} change={ecrire('alt')} aide="Read aloud to people who can’t see the image." />
        <div className="grille-2"><Nombre label="Width" min={IMAGE_MIN} max={100} suffixe="%" valeur={b.width} change={(width) => maj({ width }, `${b.id}:width`)} /><Aligner valeur={b.align} maj={maj} /></div>
        <Cases label="Rounded corners" coche={b.rounded} change={(rounded) => maj({ rounded })} />
        <Ligne label="Link" type="url" max={1000} placeholder="https://example.com" valeur={b.link} change={ecrire('link')} aide={b.link && !adresseSure(b.link) ? MAUVAISE : undefined} />
      </>
    );
    case 'video': return <Ligne label="Video link" type="url" max={1000} valeur={b.url} change={ecrire('url')} aide={b.url && !lireVideo(b.url) ? <span className="ed-erreur">This link isn’t one we can play.</span> : 'YouTube, Vimeo, Wistia, Loom, Bunny Stream, Dailymotion, Google Drive, Cloudflare Stream, Mux, or an .mp4 file.'} />;
    case 'button': return (
      <>
        <Ligne label="Text" max={LIMITES.libelle} valeur={b.label} change={ecrire('label')} />
        <Vers d={b} maj={maj} cle={b.id} outils={outils} />
        <Ligne label="Small text under the button" max={200} valeur={b.note} change={ecrire('note')} />
        <div className="grille-2">
          <Choix label="Look" valeur={b.look} change={(look) => maj({ look })} options={[['solid', 'Filled'], ['outline', 'Outline']] as const} />
          <Choix label="Size" valeur={b.size} change={(size) => maj({ size })} options={[['md', 'Medium'], ['lg', 'Large']] as const} />
        </div>
        <Aligner valeur={b.align} maj={maj} />
        <Cases label="Full width" coche={b.full} change={(full) => maj({ full })} />
      </>
    );
    case 'optin': return <Inscription b={b} maj={maj} outils={outils} />;
    case 'checkout': return (
      <>
        <Ligne label="Button text" max={LIMITES.libelle} valeur={b.button} change={ecrire('button')} />
        <div className="champ"><span>Prices and add-ons</span><div className="ed-rangee"><Link href={`${outils.reglages}?onglet=prices`} className="btn sm">{outils.prixChoisi ? 'Change' : 'Choose the price to sell'}</Link></div></div>
      </>
    );
    case 'offer': return (
      <>
        <Ligne label="Yes button" max={LIMITES.libelle} valeur={b.yes} change={ecrire('yes')} />
        <Ligne label="No button" max={LIMITES.libelle} valeur={b.no} change={ecrire('no')} />
        <div className="champ"><span>Price, and where each answer leads</span><div className="ed-rangee"><Link href={`${outils.reglages}?onglet=offer`} className="btn sm">{outils.prixChoisi ? 'Change' : 'Choose the price to sell'}</Link></div></div>
      </>
    );
    case 'countdown': return (
      <>
        <Choix label="Ends" valeur={b.mode} change={(mode) => maj({ mode })} options={[['visitor', 'A set time after the first visit'], ['fixed', 'On a date'], ...(outils.delai || b.mode === 'deadline' ? [['deadline', 'With the funnel’s time limit'] as const] : [])]} />
        {b.mode === 'fixed' ? <DateFin valeur={b.until} change={(until) => maj({ until }, `${b.id}:until`)} /> : null}
        {b.mode === 'visitor' ? <Duree minutes={b.minutes} change={(minutes) => maj({ minutes }, `${b.id}:minutes`)} /> : null}
        <Ligne label="Text above" max={200} valeur={b.label} change={ecrire('label')} />
        <Choix label="At the end" valeur={b.end} change={(end) => maj({ end })} options={[['zero', 'Stay at zero'], ['message', 'Show a message'], ['step', 'Open a step']] as const} />
        {b.end === 'message' ? <Ligne label="Message" valeur={b.message} change={ecrire('message')} /> : null}
        {b.end === 'step' ? <ChoixEtape valeur={b.step} change={(step) => maj({ step })} outils={outils} /> : null}
        <Aligner valeur={b.align} maj={maj} />
      </>
    );
    case 'bullets': return (
      <>
        <Zone label="One point per line" lignes={8} max={20_000} valeur={b.items.join('\n')} change={(v) => maj({ items: v.split('\n').slice(0, LIMITES.elements) }, `${b.id}:items`)} />
        <div className="grille-2">
          <Choix label="Mark" valeur={b.icon} change={(icon) => maj({ icon })} options={[['check', 'Check'], ['cross', 'Cross'], ['number', 'Number'], ['dot', 'Dot']] as const} />
          <Choix label="Size" valeur={b.size} change={(size) => maj({ size })} options={TAILLES} />
        </div>
      </>
    );
    case 'testimonial': return (
      <>
        <Zone label="What they said" lignes={6} max={2000} valeur={b.quote} change={ecrire('quote')} />
        <Ligne label="Name" max={100} valeur={b.name} change={ecrire('name')} />
        <Ligne label="Role or company" max={140} valeur={b.role} change={ecrire('role')} />
        <ChampImage label="Photo" valeur={b.photo} change={ecrire('photo')} />
      </>
    );
    case 'faq': {
      const poser = (items: { q: string; a: string }[], cle?: string) => maj({ items }, cle);
      const champ = (i: number, k: 'q' | 'a', v: string) => poser(b.items.map((x, j) => (j === i ? { ...x, [k]: v } : x)), `${b.id}:${i}${k}`);
      return (
        <>
          {b.items.map((x, i) => (
            <div key={i} className="ed-item">
              <div className="ed-tete"><b>Question {i + 1}</b><Gestes liste={b.items} i={i} change={poser} nom={`question ${i + 1}`} /></div>
              <input className="input" aria-label={`Question ${i + 1}`} value={x.q} maxLength={300} onChange={(e) => champ(i, 'q', e.target.value)} />
              <textarea className="textarea" aria-label={`Answer ${i + 1}`} rows={3} value={x.a} maxLength={5000} onChange={(e) => champ(i, 'a', e.target.value)} />
            </div>
          ))}
          {b.items.length < LIMITES.elements ? <button type="button" className="btn sm ed-plus" onClick={() => poser([...b.items, { q: '', a: '' }])}>Add a question</button> : null}
        </>
      );
    }
    case 'pricing': {
      const poser = (plans: Formule[], cle?: string) => maj({ plans }, cle);
      return (
        <>
          {b.plans.map((f, i) => {
            const majF: Maj = (c, cle) => poser(b.plans.map((x, j) => (j === i ? { ...x, ...c } as Formule : x)), cle);
            const cle = `${b.id}:${i}`;
            return (
              <div key={i} className="ed-item">
                <div className="ed-tete"><b>{f.name || `Plan ${i + 1}`}</b><Gestes liste={b.plans} i={i} change={poser} nom={f.name || `plan ${i + 1}`} /></div>
                <Ligne label="Name" max={80} valeur={f.name} change={(name) => majF({ name }, `${cle}:name`)} />
                <label className="champ"><span>Price</span>
                  <select className="select" value={f.price_id} onChange={(e) => majF({ price_id: e.target.value })}>
                    <option value="">Written by hand</option>
                    {outils.prix.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
                  </select>
                </label>
                {f.price_id ? null : <Ligne label="Price shown" max={60} valeur={f.price_text} change={(price_text) => majF({ price_text }, `${cle}:prix`)} />}
                <Ligne label="Text under the price" max={200} valeur={f.note} change={(note) => majF({ note }, `${cle}:note`)} />
                <Zone label="Features, one per line" lignes={4} max={6000} valeur={f.features.join('\n')} change={(v) => majF({ features: v.split('\n').slice(0, 30) }, `${cle}:features`)} />
                <Ligne label="Button text" max={LIMITES.libelle} valeur={f.button} change={(button) => majF({ button }, `${cle}:button`)} />
                <Vers d={f} maj={majF} cle={cle} outils={outils} label="Button leads to" />
                <Cases label="Highlight this plan" coche={f.featured} change={(featured) => majF({ featured })} />
              </div>
            );
          })}
          {b.plans.length < LIMITES.formules ? <button type="button" className="btn sm ed-plus" onClick={() => poser([...b.plans, formuleVide()])}>Add a plan</button> : null}
        </>
      );
    }
    case 'columns': return (
      <>
        <Choix label="Columns" valeur={b.cols.length} change={(n) => maj({ cols: n === 3 ? [...b.cols, []] : [b.cols[0], [...b.cols[1], ...(b.cols[2] ?? [])]] })} options={[[2, 'Two'], [3, 'Three']] as const} />
        {b.cols.length === 2 ? <Choix label="Widths" valeur={b.ratio} change={(ratio) => maj({ ratio })} options={[['1-1', 'Equal'], ['2-1', 'Wider on the left'], ['1-2', 'Wider on the right']] as const} /> : null}
        <Choix label="Vertical alignment" valeur={b.valign} change={(valign) => maj({ valign })} options={[['top', 'Top'], ['center', 'Center']] as const} />
      </>
    );
    case 'divider': case 'receipt': return null;
    case 'spacer': return <Nombre label="Height" min={4} max={240} suffixe="px" valeur={b.height} change={(height) => maj({ height }, `${b.id}:height`)} />;
    case 'section': return (
      <>
        <Couleur label="Background" valeur={b.background} vide="Same as the page" change={(background) => maj({ background }, `${b.id}:fond`)} />
        <div className="grille-2">
          <Choix label="Inner space" valeur={b.padding} change={(padding) => maj({ padding })} options={[['none', 'None'], ...TAILLES] as const} />
          <Choix label="Width" valeur={b.width} change={(width) => maj({ width })} options={[['page', 'Same as the page'], ['narrow', 'Narrow'], ['normal', 'Normal'], ['wide', 'Wide']] as const} />
        </div>
      </>
    );
  }
}

function Inscription({ b, maj, outils }: { b: BlocInscription; maj: Maj; outils: OutilsBloc }) {
  const pris = new Set(b.fields.map((f) => f.name));
  const base: [string, string][] = [['first_name', 'First name'], ['last_name', 'Last name'], ['phone', 'Phone']];
  const libres = [...base, ...outils.champs.map((c): [string, string] => [`custom:${c.key}`, c.label])].filter(([n]) => !pris.has(n));
  const poser = (fields: ChampInscription[], cle?: string) => maj({ fields }, cle);
  const champ = (i: number, c: Partial<ChampInscription>, cle?: string) => poser(b.fields.map((f, j) => (j === i ? { ...f, ...c } : f)), cle);
  return (
    <>
      <Ligne label="Title" valeur={b.title} change={(title) => maj({ title }, `${b.id}:title`)} />
      <div className="champ"><span>Fields</span>
        {b.fields.map((f, i) => (
          <div key={f.name} className="ed-item">
            <div className="ed-tete"><b>{f.name === 'email' ? 'Email' : base.find(([n]) => n === f.name)?.[1] ?? outils.champs.find((c) => `custom:${c.key}` === f.name)?.label ?? 'Removed field'}</b><Gestes liste={b.fields} i={i} change={poser} nom={f.label || 'field'} fixe={f.name === 'email'} /></div>
            <input className="input" aria-label="Label" value={f.label} maxLength={80} onChange={(e) => champ(i, { label: e.target.value }, `${b.id}:${f.name}`)} />
            {f.name === 'email' ? null : <Cases label="Required" coche={f.required} change={(required) => champ(i, { required })} />}
            {f.name === 'phone' ? (
              <label className="champ"><span>Country selected at first</span>
                <select className="select" value={f.country} onChange={(e) => champ(i, { country: e.target.value })}>
                  <option value="">None, the visitor chooses</option>
                  {PAYS.map((p) => <option key={p.code} value={p.code}>{p.nom}</option>)}
                </select>
              </label>
            ) : null}
          </div>
        ))}
        {libres.length && b.fields.length < LIMITES.champs ? (
          <select className="select" value="" aria-label="Add a field" onChange={(e) => { const c = libres.find(([n]) => n === e.target.value); if (c) poser([...b.fields, { name: c[0], label: c[1], required: false, country: '' }]); }}>
            <option value="">Add a field</option>
            {libres.map(([n, nom]) => <option key={n} value={n}>{nom}</option>)}
          </select>
        ) : null}
      </div>
      {pris.has('phone') ? <Zone label="Text message agreement" lignes={6} max={900} valeur={b.sms_text} change={(sms_text) => maj({ sms_text }, `${b.id}:sms`)} aide="Shown next to a checkbox the visitor can leave empty. Left blank, the checkbox is removed." /> : null}
      <Ligne label="Button text" max={LIMITES.libelle} valeur={b.button} change={(button) => maj({ button }, `${b.id}:button`)} />
      <Zone label="Text under the button" lignes={3} max={600} valeur={b.note} change={(note) => maj({ note }, `${b.id}:note`)} aide="Kept with each sign-up as proof of agreement." />
      <Choix label="Look" valeur={b.look} change={(look) => maj({ look })} options={[['card', 'In a card'], ['plain', 'Plain']] as const} />
      <div className="champ"><span>After sign-up</span><div className="ed-rangee"><Link href={`${outils.reglages}?onglet=signup`} className="btn sm">Tags, emails and next page</Link></div></div>
    </>
  );
}

const deux = (n: number) => String(n).padStart(2, '0');
function DateFin({ valeur, change }: { valeur: string; change: (iso: string) => void }) {
  const d = valeur ? new Date(valeur) : null;
  const local = d ? `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}T${deux(d.getHours())}:${deux(d.getMinutes())}` : '';
  return (
    <label className="champ"><span>End date</span>
      <input className="input" type="datetime-local" value={local} onChange={(e) => { const t = new Date(e.target.value); change(Number.isNaN(t.getTime()) ? '' : t.toISOString()); }} />
      <small>Your time: {Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, ' ')}. Same moment for every visitor.</small>
    </label>
  );
}
const UNITES = [[1440, 'Days'], [60, 'Hours'], [1, 'Minutes']] as const;
function Duree({ minutes, change }: { minutes: number; change: (m: number) => void }) {
  const [unite, setUnite] = useState<number>(() => UNITES.find(([u]) => minutes % u === 0)![0]);
  const max = Math.floor(525_600 / unite);
  return (
    <div className="grille-2">
      <Nombre label="Duration" min={1} max={max} valeur={Math.max(1, Math.round(minutes / unite))} change={(n) => change(n * unite)} />
      <Choix label="Unit" valeur={unite} change={(u) => { const n = Math.max(1, Math.round(minutes / unite)); setUnite(u); change(Math.min(525_600, n * u)); }} options={UNITES} />
    </div>
  );
}

export function ReglagesStyle({ s, maj }: { s: StylePage; maj: (c: Partial<StylePage>, cle?: string) => void }) {
  return (
    <>
      <Couleur label="Accent" valeur={s.accent} change={(accent) => maj({ accent: accent || s.accent }, 'style:accent')} />
      <Couleur label="Background" valeur={s.background} change={(background) => maj({ background: background || s.background }, 'style:fond')} />
      <Choix label="Font" valeur={s.font} change={(font) => maj({ font })} options={[['system', 'System'], ['serif', 'Serif'], ['rounded', 'Rounded']] as const} />
      <Choix label="Corners" valeur={s.radius} change={(radius) => maj({ radius })} options={[['none', 'Square'], ['medium', 'Rounded'], ['large', 'Very rounded']] as const} />
      <Choix label="Width" valeur={s.width} change={(width) => maj({ width })} options={[['narrow', 'Narrow'], ['normal', 'Normal'], ['wide', 'Wide']] as const} />
    </>
  );
}
