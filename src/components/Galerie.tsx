'use client';
// La vidéo et les images en haut de la page de vente : une grande vue, et les vignettes dessous dès qu'il y en a deux.
import { useState } from 'react';
import type { Video } from '@/lib/video';
import { Lecture } from '@/components/icones';

export default function Galerie({ video, images, titre }: { video: Video | null; images: string[]; titre: string }) {
  const vues = [...(video ? [{ video, image: null }] : []), ...images.map((image) => ({ video: null, image }))];
  const [i, setI] = useState(0);
  const v = vues[i] ?? vues[0];
  if (!v) return null;
  const apercu = video?.fournisseur === 'youtube' ? `https://i.ytimg.com/vi/${video.embed.match(/embed\/([^?]+)/)?.[1]}/mqdefault.jpg` : null;
  return (
    <div className="galerie-vente">
      <div className="galerie-vue">
        {v.image ? <img src={v.image} alt="" />
          : v.video!.fournisseur === 'fichier' ? <video src={v.video!.embed} controls playsInline preload="metadata" />
          : <iframe src={v.video!.embed} title={titre} allow="autoplay; fullscreen; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />}
      </div>
      {vues.length > 1 ? (
        <div className="galerie-vignettes">
          {vues.map((x, n) => (
            <button key={n} type="button" aria-pressed={n === i} aria-label={x.video ? 'Video' : `Image ${n + (video ? 0 : 1)}`} onClick={() => setI(n)}>
              {x.image || apercu ? <img src={x.image ?? apercu!} alt="" loading="lazy" /> : null}
              {x.video ? <span><Lecture size={18} /></span> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
