'use client';
// Les webhooks sortants : en ajouter un (le secret de signature ne se montre qu'une fois), le régler, l'essayer.
import { startTransition, useActionState, useEffect, useState, type FormEvent } from 'react';
import { useFermerAjout } from '@/components/Ajout';
import BoutonEnvoi from '@/components/BoutonEnvoi';
import Confirmer from '@/components/Confirmer';
import Copier from '@/components/Copier';
import { ajouterWebhook, basculerWebhook, enregistrerWebhook, renouvelerSecret, retirerWebhook, testerWebhook, type EtatSecret } from '@/app/studio/automatisations/actions';

// <form action> vide les champs après chaque envoi, refus compris : ici, une adresse refusée reste à corriger.
function useEnvoi(action: (e: EtatSecret, f: FormData) => Promise<EtatSecret>) {
  const [etat, agir, enCours] = useActionState(action, {} as EtatSecret);
  const envoyer = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    startTransition(() => agir(f));
  };
  return { etat, envoyer, enCours };
}

export interface GroupeEvenements { famille: string; evenements: { type: string; label: string }[] }

function Champs({ groupes, url = '', choisis = [] }: { groupes: GroupeEvenements[]; url?: string; choisis?: string[] }) {
  return (
    <>
      <label className="champ"><span>URL</span><input className="input" name="url" type="url" required maxLength={1000} placeholder="https://example.com/hook" defaultValue={url} /></label>
      <fieldset className="webhook-evenements">
        <legend>Events to send</legend>
        {groupes.map((g) => (
          <div key={g.famille}><span>{g.famille}</span>
            <div>{g.evenements.map((e) => <label key={e.type} className="case"><input type="checkbox" name="events" value={e.type} defaultChecked={choisis.includes(e.type)} /><span>{e.label}</span></label>)}</div>
          </div>
        ))}
      </fieldset>
    </>
  );
}

function Secret({ valeur, fermer }: { valeur: string; fermer: () => void }) {
  return (
    <div className="form">
      <div className="champ"><span>Signing secret</span><Copier valeur={valeur} /><small>Copy it now: it won’t be shown again. Your server uses it to check the webhook-signature header of every call.</small></div>
      <div className="pied-form"><button type="button" className="btn" onClick={fermer}>Done</button></div>
    </div>
  );
}

export function NouveauWebhook({ groupes }: { groupes: GroupeEvenements[] }) {
  const { etat, envoyer, enCours } = useEnvoi(ajouterWebhook);
  const fermer = useFermerAjout();
  if (etat.secret) return <Secret valeur={etat.secret} fermer={() => fermer?.()} />;
  return (
    <form onSubmit={envoyer} className="form">
      <Champs groupes={groupes} />
      {etat.erreur ? <p className="message erreur" role="alert">{etat.erreur}</p> : null}
      <div className="pied-form"><button type="submit" className="btn primaire" disabled={enCours}>{enCours ? 'Adding…' : 'Add'}</button></div>
    </form>
  );
}

export interface WebhookAffiche {
  id: string; url: string; events: string[]; noms: string; active: boolean;
  etat: { mot: string; ton: string; detail: string } | null;
  livraisons: { id: string; nom: string; quand: string; etat: string }[];
}

export function CarteWebhook({ w, groupes }: { w: WebhookAffiche; groupes: GroupeEvenements[] }) {
  const [mode, setMode] = useState<'' | 'modifier' | 'secret'>('');
  const [essai, essayer] = useActionState(testerWebhook, {});
  const { etat: edition, envoyer: enregistrer, enCours: enregistre } = useEnvoi(enregistrerWebhook);
  const [secret, renouveler] = useActionState(renouvelerSecret, {});
  const [montre, setMontre] = useState<string | null>(null);
  useEffect(() => { if (edition.ok) setMode(''); }, [edition]);
  useEffect(() => { if (secret.secret) { setMontre(secret.secret); setMode(''); } }, [secret]);
  return (
    <article className="carte pad webhook">
      <div className="webhook-tete">
        <div><b>{w.url}</b><small>{w.noms}</small>{w.etat ? <small>{w.etat.detail}</small> : null}</div>
        {!w.active ? <span className="badge">Off</span> : w.etat ? <span className={`badge ${w.etat.ton}`}>{w.etat.mot}</span> : <span className="badge">Nothing sent yet</span>}
      </div>
      {montre ? <Secret valeur={montre} fermer={() => setMontre(null)} /> : mode === 'modifier' ? (
        <form onSubmit={enregistrer} className="form">
          <input type="hidden" name="id" value={w.id} />
          <Champs groupes={groupes} url={w.url} choisis={w.events} />
          {edition.erreur ? <p className="message erreur" role="alert">{edition.erreur}</p> : null}
          <div className="pied-form"><button type="button" className="btn" onClick={() => setMode('')}>Cancel</button><button type="submit" className="btn primaire" disabled={enregistre}>{enregistre ? 'Saving…' : 'Save'}</button></div>
        </form>
      ) : (
        <div className="webhook-outils">
          <form action={essayer}><input type="hidden" name="id" value={w.id} /><BoutonEnvoi className="btn sm" enCours="Sending…">Send a test</BoutonEnvoi></form>
          <button type="button" className="btn sm" onClick={() => setMode('modifier')}>Edit</button>
          {mode === 'secret' ? (
            <form action={renouveler} className="confirmer">
              <input type="hidden" name="id" value={w.id} />
              <span>The current secret stops working. Continue?</span>
              <button type="button" className="btn sm" onClick={() => setMode('')}>Cancel</button>
              <BoutonEnvoi className="btn danger sm" enCours="Creating…">Create a new one</BoutonEnvoi>
            </form>
          ) : <button type="button" className="btn sm" onClick={() => setMode('secret')}>New secret</button>}
          <form action={basculerWebhook}><input type="hidden" name="id" value={w.id} /><input type="hidden" name="active" value={w.active ? '0' : '1'} /><BoutonEnvoi className="btn sm">{w.active ? 'Turn off' : 'Turn on'}</BoutonEnvoi></form>
          <Confirmer action={retirerWebhook} champs={{ id: w.id }} question="Delete this webhook?" classe="btn discret sm" />
        </div>
      )}
      {essai.ok ? <p className="message ok" role="status">{essai.ok}</p> : null}
      {essai.erreur ? <p className="message erreur" role="alert">{essai.erreur}</p> : null}
      {w.livraisons.length ? (
        <details>
          <summary>Last deliveries</summary>
          <ul className="webhook-livraisons">{w.livraisons.map((l) => <li key={l.id}><span>{l.nom} <small>{l.quand}</small></span><small>{l.etat}</small></li>)}</ul>
        </details>
      ) : null}
    </article>
  );
}
