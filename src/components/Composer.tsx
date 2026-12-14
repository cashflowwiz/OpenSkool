'use client';
// Le champ d'écriture de la Communauté, sur le modèle de Skool : « Écrire quelque chose » s'ouvre en titre et texte,
// avec pièce jointe, lien, vidéo, sondage, emoji, GIF et catégorie. Les images sont réduites ici avant l'envoi.
import { useActionState, useEffect, useRef, useState } from 'react';
import BoutonEnvoi from './BoutonEnvoi';
import { Croix, Fichier, Maillon, Sondage, Sourire, Trombone, VideoIcone } from './icones';
import { publierDiscussion, type EtatCommunaute } from '@/app/(membre)/communaute/actions';

const EMOJIS = ['😀', '😂', '🤣', '😊', '😍', '🥳', '😎', '🤔', '😅', '😭', '🤯', '😴', '🙄', '😬', '🫡', '😇', '👍', '👎', '👏', '🙏', '💪', '🙌', '🤝', '👀',
  '🔥', '🚀', '💯', '✅', '❌', '⭐', '🎉', '🏆', '🎯', '💡', '⚡', '🧠', '💰', '📈', '📉', '📌', '✍️', '☕', '❤️', '💀'];
const OCTETS_MAX = 4_000_000;

type Outil = null | 'lien' | 'video' | 'emoji' | 'gif';
interface Gif { id: string; apercu: string; url: string; titre: string }

async function reduireImage(f: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return f; // GIF et PDF partent tels quels
  const img = await createImageBitmap(f);
  const k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/webp', 0.84));
  return blob ? new File([blob], f.name.replace(/\.[^.]+$/, '') + '.webp', { type: 'image/webp' }) : f;
}

export default function Composer({ avatar, nom, communaute, categories, gifDispo }: {
  avatar: React.ReactNode; nom: string; communaute: string; categories: { id: string; nom: string }[]; gifDispo: boolean;
}) {
  const [etat, agir] = useActionState(publierDiscussion, {} as EtatCommunaute);
  const [ouvert, setOuvert] = useState(false);
  const [outil, setOutil] = useState<Outil>(null);
  const [corps, setCorps] = useState('');
  const [titre, setTitre] = useState('');
  const [lien, setLien] = useState('');
  const [video, setVideo] = useState('');
  const [gif, setGif] = useState<Gif | null>(null);
  const [pieces, setPieces] = useState<File[]>([]);
  const [erreurPiece, setErreurPiece] = useState('');
  const [sondage, setSondage] = useState<string[] | null>(null);
  const [recherche, setRecherche] = useState('');
  const [gifs, setGifs] = useState<Gif[]>([]);
  const zone = useRef<HTMLTextAreaElement>(null);
  const fichiers = useRef<HTMLInputElement>(null);
  const formulaire = useRef<HTMLFormElement>(null);

  // Les pièces choisies rejoignent le champ de fichiers du formulaire, pour partir avec lui.
  useEffect(() => {
    if (!fichiers.current) return;
    const dt = new DataTransfer();
    pieces.forEach((p) => dt.items.add(p));
    fichiers.current.files = dt.files;
  }, [pieces]);

  // Les images jointes se voient en vignettes, comme chez Skool.
  const [apercus, setApercus] = useState<(string | null)[]>([]);
  useEffect(() => {
    const urls = pieces.map((p) => (p.type.startsWith('image/') ? URL.createObjectURL(p) : null));
    setApercus(urls);
    return () => urls.forEach((u) => u && URL.revokeObjectURL(u));
  }, [pieces]);
  const [survol, setSurvol] = useState(false);

  useEffect(() => {
    if (outil !== 'gif') return;
    const t = setTimeout(async () => {
      const r = await fetch(`/api/gif?q=${encodeURIComponent(recherche)}`).catch(() => null);
      setGifs(r?.ok ? ((await r.json()) as { gifs: Gif[] }).gifs : []);
    }, 300);
    return () => clearTimeout(t);
  }, [outil, recherche]);

  const inserer = (texte: string) => {
    const z = zone.current;
    const debut = z?.selectionStart ?? corps.length, fin = z?.selectionEnd ?? corps.length;
    const avant = corps.slice(0, debut), apres = corps.slice(fin);
    const sep = avant && !/\s$/.test(avant) && texte.length > 2 ? ' ' : '';
    setCorps(avant + sep + texte + apres);
    requestAnimationFrame(() => { z?.focus(); const p = (avant + sep + texte).length; z?.setSelectionRange(p, p); });
  };

  const ajouterPieces = async (liste: FileList | null) => {
    if (!liste || !liste.length) return;
    setErreurPiece('');
    const permis = [...liste].filter((f) => /^(image\/(jpeg|png|webp|gif)|application\/pdf)$/.test(f.type));
    if (permis.length < liste.length) setErreurPiece('Pièces jointes acceptées : images (JPEG, PNG, WebP, GIF) et PDF.');
    if (!permis.length) return;
    const reduites = await Promise.all(permis.map(reduireImage));
    const toutes = [...pieces, ...reduites].slice(0, 4);
    if (toutes.reduce((n, p) => n + p.size, 0) > OCTETS_MAX) { setErreurPiece('4 Mo au plus pour toutes les pièces jointes.'); return; }
    setPieces(toutes);
  };

  if (!ouvert) {
    return (
      <button type="button" className="carte composer" onClick={() => setOuvert(true)}>
        {avatar}<span>Écrire quelque chose</span>
      </button>
    );
  }

  const basculer = (o: Exclude<Outil, null>) => setOutil(outil === o ? null : o);

  return (
    <form ref={formulaire} action={agir} className={`carte composer ouvert${survol ? ' survol' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setSurvol(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setSurvol(false); }}
      onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); setSurvol(false); void ajouterPieces(e.dataTransfer.files); } }}>
      <div className="composer-tete">{avatar}<span><b>{nom}</b> <span className="faint">publie dans</span> <b>{communaute}</b></span></div>
      <label className="sr" htmlFor="q-titre">Titre</label>
      <input id="q-titre" name="titre" className="composer-titre" placeholder="Titre" maxLength={160} required autoFocus value={titre} onChange={(e) => setTitre(e.target.value)} />
      <label className="sr" htmlFor="q-corps">Texte</label>
      <textarea id="q-corps" ref={zone} name="corps" className="composer-corps" placeholder="Écrivez quelque chose…" maxLength={5000} rows={4} value={corps} onChange={(e) => setCorps(e.target.value)}
        onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); void ajouterPieces(e.clipboardData.files); } }} />

      {video ? <div className="composer-joint"><VideoIcone size={16} /><span>{video}</span><button type="button" aria-label="Retirer la vidéo" onClick={() => setVideo('')}><Croix size={15} /></button></div> : null}
      {gif ? <div className="composer-gif"><img src={gif.apercu} alt={gif.titre} /><button type="button" aria-label="Retirer le GIF" onClick={() => setGif(null)}><Croix size={15} /></button></div> : null}
      {apercus.some((x) => x) ? (
        <div className="composer-images">
          {pieces.map((p, i) => apercus[i] ? (
            <div key={`${p.name}-${i}`} className="composer-image">
              <img src={apercus[i]!} alt={p.name} />
              <button type="button" aria-label={`Retirer ${p.name}`} onClick={() => setPieces(pieces.filter((_, k) => k !== i))}><Croix size={15} /></button>
            </div>
          ) : null)}
        </div>
      ) : null}
      {pieces.some((p) => !p.type.startsWith('image/')) ? (
        <div className="composer-pieces">
          {pieces.map((p, i) => p.type.startsWith('image/') ? null : (
            <div key={`${p.name}-${i}`} className="composer-joint">
              <Fichier size={16} /><span>{p.name}</span><span className="faint small">{Math.max(1, Math.round(p.size / 1000))} Ko</span>
              <button type="button" aria-label={`Retirer ${p.name}`} onClick={() => setPieces(pieces.filter((_, k) => k !== i))}><Croix size={15} /></button>
            </div>
          ))}
        </div>
      ) : null}
      {erreurPiece ? <span className="small" style={{ color: 'var(--red)' }} role="alert">{erreurPiece}</span> : null}

      {sondage ? (
        <div className="composer-sondage">
          <div className="ligne" style={{ justifyContent: 'space-between' }}><b>Sondage</b><button type="button" className="btn discret sm" onClick={() => setSondage(null)}>Retirer</button></div>
          {sondage.map((o, i) => (
            <div key={i} className="ligne serre">
              <input className="input" name="option" placeholder={`Option ${i + 1}`} maxLength={120} value={o} onChange={(e) => setSondage(sondage.map((x, k) => (k === i ? e.target.value : x)))} />
              {sondage.length > 2 ? <button type="button" className="btn discret sm" aria-label={`Retirer l'option ${i + 1}`} onClick={() => setSondage(sondage.filter((_, k) => k !== i))}><Croix size={16} /></button> : null}
            </div>
          ))}
          {sondage.length < 10 ? <button type="button" className="btn sm" style={{ justifySelf: 'start' }} onClick={() => setSondage([...sondage, ''])}>Ajouter une option</button> : null}
          <input type="hidden" name="sondage" value="1" />
        </div>
      ) : null}

      <input ref={fichiers} type="file" name="piece" multiple accept="image/jpeg,image/png,image/webp,image/gif,application/pdf" className="sr" tabIndex={-1} aria-hidden="true" />
      <input type="hidden" name="video" value={video} />
      <input type="hidden" name="gif" value={gif?.url ?? ''} />

      <div className="composer-barre">
        <div className="composer-outils">
          <label className="outil" title="Ajouter une pièce jointe" aria-label="Ajouter une pièce jointe">
            <Trombone size={20} />
            <input type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif,application/pdf" className="sr" onChange={(e) => { void ajouterPieces(e.target.files); e.target.value = ''; }} />
          </label>
          <button type="button" className="outil" title="Ajouter un lien" aria-label="Ajouter un lien" aria-pressed={outil === 'lien'} onClick={() => basculer('lien')}><Maillon size={20} /></button>
          <button type="button" className="outil" title="Ajouter une vidéo" aria-label="Ajouter une vidéo" aria-pressed={outil === 'video'} onClick={() => basculer('video')}><VideoIcone size={20} /></button>
          <button type="button" className="outil" title="Ajouter un sondage" aria-label="Ajouter un sondage" aria-pressed={Boolean(sondage)} onClick={() => setSondage(sondage ?? ['', '', ''])}><Sondage size={20} /></button>
          <button type="button" className="outil" title="Ajouter un emoji" aria-label="Ajouter un emoji" aria-pressed={outil === 'emoji'} onClick={() => basculer('emoji')}><Sourire size={20} /></button>
          {gifDispo ? <button type="button" className="outil gif" title="Ajouter un GIF" aria-label="Ajouter un GIF" aria-pressed={outil === 'gif'} onClick={() => basculer('gif')}>GIF</button> : null}
          <select name="categorie" className="composer-categorie" required defaultValue="" aria-label="Catégorie">
            <option value="" disabled>Choisir une catégorie</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
          </select>

          {outil === 'lien' || outil === 'video' ? (
            <div className="composer-pop" role="dialog" aria-label={outil === 'lien' ? 'Ajouter un lien' : 'Ajouter une vidéo'}>
              <input className="input" inputMode="url" autoFocus placeholder={outil === 'lien' ? 'https://' : 'Lien YouTube ou Vimeo'}
                value={lien} onChange={(e) => setLien(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (e.currentTarget.nextElementSibling as HTMLButtonElement)?.click(); } }} />
              <button type="button" className="btn primaire sm" onClick={() => {
                const v = lien.trim();
                if (v) { if (outil === 'lien') inserer(v); else setVideo(v); }
                setLien(''); setOutil(null);
              }}>Ajouter</button>
            </div>
          ) : null}
          {outil === 'emoji' ? (
            <div className="composer-pop emojis" role="dialog" aria-label="Emojis">
              {EMOJIS.map((e) => <button key={e} type="button" onClick={() => inserer(e)}>{e}</button>)}
            </div>
          ) : null}
          {outil === 'gif' ? (
            <div className="composer-pop gifs" role="dialog" aria-label="GIF">
              <input className="input" autoFocus placeholder="Rechercher" value={recherche} onChange={(e) => setRecherche(e.target.value)} />
              <div className="gifs-grille">
                {gifs.map((g) => <button key={g.id} type="button" onClick={() => { setGif(g); setOutil(null); }}><img src={g.apercu} alt={g.titre} loading="lazy" /></button>)}
              </div>
              <span className="small faint">Fourni par GIPHY</span>
            </div>
          ) : null}
        </div>
        <div className="composer-envoi">
          <button type="button" className="btn discret" onClick={() => { setOuvert(false); setOutil(null); }}>Annuler</button>
          <BoutonEnvoi className="btn primaire" enCours="Publication…" disabled={!titre.trim()}>Publier</BoutonEnvoi>
        </div>
      </div>
      {etat.erreur ? <span className="small" style={{ color: 'var(--red)' }} role="alert">{etat.erreur}</span> : null}
    </form>
  );
}
