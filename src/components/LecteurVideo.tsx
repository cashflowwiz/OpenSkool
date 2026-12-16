'use client';
// Le lecteur de la vidéo d'une leçon. Pour les fichiers vidéo, YouTube, Vimeo et Wistia, il lit la position pendant
// la lecture et note les tranches (1 % de la vidéo chacune) vues en lecture continue ; un saut ne compte pas.
// Les tranches partent au serveur toutes les 10 secondes quand elles ont changé, et quand on quitte la page.
import { useEffect, useRef } from 'react';
import type { Video } from '@/lib/video';

declare global { interface Window { _wq?: unknown[] } }

// L'adresse qui reçoit les tranches, sous le préfixe du site s'il en a un (next.config.ts).
const API = `${process.env.NEXT_PUBLIC_BASE ?? ''}/api/vues`;

export default function LecteurVideo({ video, titre, lecon }: { video: Video; titre: string; lecon: string }) {
  const cadre = useRef<HTMLIFrameElement>(null);
  const fichier = useRef<HTMLVideoElement>(null);
  const etat = useRef({ tranches: new Array<number>(100).fill(0), duree: 0, dernier: -1, change: false });

  useEffect(() => {
    const e = etat.current;
    const noter = (t: number, d: number) => {
      if (!(d > 0) || !(t >= 0)) return;
      e.duree = d;
      // Une lecture continue avance de peu entre deux relevés : on note toutes les tranches parcourues.
      if (e.dernier >= 0 && t >= e.dernier && t - e.dernier <= 3) {
        const a = Math.min(99, Math.floor((e.dernier / d) * 100));
        const b = Math.min(99, Math.floor((t / d) * 100));
        for (let i = a; i <= b; i++) if (!e.tranches[i]) { e.tranches[i] = 1; e.change = true; }
      }
      e.dernier = t;
    };
    const envoyer = (fin = false) => {
      if (!e.change) return;
      e.change = false;
      const corps = JSON.stringify({ lecon, tranches: e.tranches.join(''), duree: e.duree || undefined });
      if (fin && navigator.sendBeacon) navigator.sendBeacon(API, new Blob([corps], { type: 'application/json' }));
      else fetch(API, { method: 'POST', body: corps, headers: { 'Content-Type': 'application/json' }, keepalive: true }).catch(() => { e.change = true; });
    };
    const minuteur = setInterval(() => envoyer(), 10000);
    const quitter = () => envoyer(true);
    addEventListener('pagehide', quitter);
    const visibilite = () => { if (document.visibilityState === 'hidden') envoyer(true); };
    document.addEventListener('visibilitychange', visibilite);

    let arret = () => {};
    const f = video.fournisseur;
    if (f === 'fichier' && fichier.current) {
      const v = fichier.current;
      const maj = () => { if (!v.paused && !v.seeking) noter(v.currentTime, v.duration); else e.dernier = v.currentTime; };
      v.addEventListener('timeupdate', maj);
      arret = () => v.removeEventListener('timeupdate', maj);
    } else if ((f === 'youtube' || f === 'vimeo') && cadre.current) {
      const ifr = cadre.current;
      const origine = new URL(video.embed).origin;
      const parler = (m: unknown) => ifr.contentWindow?.postMessage(f === 'youtube' ? JSON.stringify(m) : m, origine);
      const brancher = () => {
        if (f === 'youtube') parler({ event: 'listening', id: 1, channel: 'widget' });
        else parler({ method: 'addEventListener', value: 'timeupdate' });
      };
      let yt = { t: 0, d: 0, joue: false };
      const message = (ev: MessageEvent) => {
        if (ev.origin !== origine || ev.source !== ifr.contentWindow) return;
        let m: { event?: string; info?: { currentTime?: number; duration?: number; playerState?: number }; data?: { seconds?: number; duration?: number } };
        try { m = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data; } catch { return; }
        if (!m || typeof m !== 'object') return;
        if (f === 'vimeo') {
          if (m.event === 'ready') brancher();
          else if (m.event === 'timeupdate' && m.data) noter(Number(m.data.seconds), Number(m.data.duration));
          return;
        }
        if (m.event === 'onReady') brancher();
        if ((m.event === 'infoDelivery' || m.event === 'initialDelivery') && m.info) {
          if (typeof m.info.duration === 'number') yt.d = m.info.duration;
          if (typeof m.info.playerState === 'number') yt.joue = m.info.playerState === 1;
          if (typeof m.info.currentTime === 'number') { yt.t = m.info.currentTime; if (yt.joue) noter(yt.t, yt.d); else e.dernier = yt.t; }
        }
      };
      addEventListener('message', message);
      ifr.addEventListener('load', brancher);
      const relance = setInterval(brancher, 3000);
      setTimeout(() => clearInterval(relance), 15000);
      arret = () => { removeEventListener('message', message); ifr.removeEventListener('load', brancher); clearInterval(relance); };
    } else if (f === 'wistia' && video.id) {
      // Wistia : son script (E-v1.js) donne les événements des lecteurs en cadre de la page.
      window._wq = window._wq || [];
      const id = video.id;
      window._wq.push({ id, onReady: (v: { bind: (n: string, cb: (s: number) => void) => void; duration: () => number; state: () => string }) => {
        v.bind('secondchange', (s: number) => { if (v.state() === 'playing') noter(s, v.duration()); else e.dernier = s; });
      } });
      if (!document.querySelector('script[data-wistia]')) {
        const s = document.createElement('script');
        s.src = 'https://fast.wistia.net/assets/external/E-v1.js'; s.async = true; s.dataset.wistia = '1';
        document.head.appendChild(s);
      }
    }
    return () => { arret(); clearInterval(minuteur); removeEventListener('pagehide', quitter); document.removeEventListener('visibilitychange', visibilite); envoyer(true); };
  }, [video, lecon]);

  if (video.fournisseur === 'fichier') return <video ref={fichier} src={video.embed} controls playsInline preload="metadata" controlsList="nodownload" />;
  return (
    <iframe ref={cadre} src={video.embed} title={titre} allow="autoplay; fullscreen; picture-in-picture; clipboard-write" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen
      {...(video.fournisseur === 'wistia' ? { className: 'wistia_embed', name: 'wistia_embed' } : {})} />
  );
}
