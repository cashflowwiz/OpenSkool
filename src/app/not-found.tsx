import Link from 'next/link';

export default function Introuvable() {
  return (
    <main className="connexion">
      <div className="carte boite" style={{ textAlign: 'center' }}>
        <h1>Page introuvable</h1>
        <p className="muted" style={{ margin: '8px 0 22px' }}>Elle a peut-être été déplacée.</p>
        <Link href="/accueil" className="btn primaire">Retour aux formations</Link>
      </div>
    </main>
  );
}
