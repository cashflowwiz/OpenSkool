import Link from 'next/link';

export default function Introuvable() {
  return (
    <main className="connexion">
      <div className="carte boite" style={{ textAlign: 'center' }}>
        <h1>Page not found</h1>
        <p className="muted" style={{ margin: '8px 0 22px' }}>It may have been moved.</p>
        <Link href="/accueil" className="btn primaire">Back to courses</Link>
      </div>
    </main>
  );
}
