// Ajoute à chaque page une politique de sécurité du contenu avec un nonce neuf : seuls les scripts
// de l'application s'exécutent, la page ne se laisse pas encadrer ailleurs, et seuls les lecteurs
// vidéo reconnus (lib/video.ts), et le paiement Whop de la page de vente, peuvent s'afficher en cadre.
// Passe aussi le chemin demandé à la mise en page, qui mène à /installation tant que le site n'est pas installé.
import { NextResponse, type NextRequest } from 'next/server';
import { contentSecurityPolicy } from '@whop/elements';
import { ORIGINES_LECTEURS } from '@/lib/video';

// Ce que le formulaire de carte de Whop charge, sur la page de paiement et elle seule.
const whop = (directive: string): string => [...new Set([contentSecurityPolicy(), contentSecurityPolicy({ environment: 'sandbox' })].flatMap((p) => (p.directives as Record<string, readonly string[]>)[directive] ?? []))].join(' ');
const WHOP = { connect: whop('connect-src'), frame: whop('frame-src') };

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const dev = process.env.NODE_ENV === 'development';
  const paiement = pathname === '/paiement/whop';
  const csp = [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? ` 'unsafe-eval'` : ''}`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' https: data: blob:`,
    `font-src 'self' https://applepay.cdn-apple.com`,
    `connect-src 'self' https://*.wistia.com https://*.wistia.net https://whop.com https://*.whop.com https://t.whop.tw https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://*.google.com https://*.doubleclick.net https://www.googleadservices.com https://*.facebook.com https://connect.facebook.net https://*.tiktok.com https://*.tiktokw.us${paiement ? ` ${WHOP.connect}` : ''}`,
    `frame-src ${ORIGINES_LECTEURS.join(' ')} https://whop.com https://*.whop.com${paiement ? ` ${WHOP.frame}` : ''}`,
    `media-src 'self' https: blob:`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
    ...(process.env.SITE_URL?.startsWith('https://') ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('x-chemin', pathname);
  requestHeaders.set('Content-Security-Policy', csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: [
    { source: '/((?!api|_next/static|_next/image|favicon.ico|icon.png).*)', missing: [{ type: 'header', key: 'next-router-prefetch' }, { type: 'header', key: 'purpose', value: 'prefetch' }] },
  ],
};
