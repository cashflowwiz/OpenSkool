// Une image de couverture (formation, encart) : chargée en priorité quand elle est en haut de page, en différé sinon.
export default function Couverture({ src, prioritaire = false }: { src: string; prioritaire?: boolean }) {
  const charge = prioritaire ? { fetchPriority: 'high' as const } : { loading: 'lazy' as const };
  return <img className="couverture-img" src={src} alt="" decoding="async" {...charge} />;
}
