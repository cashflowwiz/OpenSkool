// Le texte d'une publication, avec ses liens cliquables (validés par le formateur avant d'être vus des membres).
// React échappe le texte ; seuls des liens http(s) deviennent des balises, ouvertes à part et sans transmettre de poids.
const URL_TEXTE = /(https?:\/\/[^\s<>"]+|www\.[^\s<>"]+)/g;

export default function TexteLiens({ texte }: { texte: string }) {
  const morceaux = texte.split(URL_TEXTE);
  return (
    <>
      {morceaux.map((m, i) => {
        if (i % 2 === 0) return m;
        const propre = m.replace(/[.,;:!?)\]]+$/, '');
        const reste = m.slice(propre.length);
        const href = propre.startsWith('www.') ? `https://${propre}` : propre;
        return <span key={i}><a href={href} className="lien" target="_blank" rel="nofollow ugc noopener noreferrer">{propre}</a>{reste}</span>;
      })}
    </>
  );
}
