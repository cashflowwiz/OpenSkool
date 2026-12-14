import Script from 'next/script';
import { lirePixels } from '@/lib/pixels';

// Les pixels de mesure sur toutes les pages (vente, remerciement, espace membre), réglés dans l'onglet Pixels
// de l'admin (src/lib/pixels.ts). Chaque script porte le nonce de la politique de sécurité du contenu
// (src/proxy.ts). Les identifiants ont été vérifiés par motif strict avant d'entrer dans les scripts.
export default async function Analytics({ nonce }: { nonce?: string }) {
  let p;
  try { p = await lirePixels(); } catch { return null; }
  const google = [p.ga, p.gads].filter(Boolean) as string[];
  return (
    <>
      {google.length ? (
        <>
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${google[0]}`} strategy="afterInteractive" nonce={nonce} />
          <Script id="px-google" strategy="afterInteractive" nonce={nonce}>
            {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
${google.map((id) => `gtag('config', '${id}');`).join('\n')}`}
          </Script>
        </>
      ) : null}
      {p.meta ? (
        <Script id="px-meta" strategy="afterInteractive" nonce={nonce}>
          {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};
if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
fbq('init', '${p.meta}');
fbq('track', 'PageView');`}
        </Script>
      ) : null}
      {p.tiktok ? (
        <Script id="px-tiktok" strategy="afterInteractive" nonce={nonce}>
          {`!function (w, d, t) {w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie","holdConsent","revokeConsent","grantConsent"];ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e};ttq.load=function(e,n){var r="https://analytics.tiktok.com/i18n/pixel/events.js";ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=r,ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};var s=d.createElement("script");s.type="text/javascript",s.async=!0,s.src=r+"?sdkid="+e+"&lib="+t;var a=d.getElementsByTagName("script")[0];a.parentNode.insertBefore(s,a)};
ttq.load('${p.tiktok}');
ttq.page();
}(window, document, 'ttq');`}
        </Script>
      ) : null}
    </>
  );
}
