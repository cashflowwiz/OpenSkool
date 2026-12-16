import type { NextConfig } from 'next';
import { ORIGINES_LECTEURS } from './src/lib/video';

const securite = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: `camera=(), microphone=(), geolocation=(), payment=(), fullscreen=(self ${ORIGINES_LECTEURS.map((o) => `"${o}"`).join(' ')})` },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
];

const config: NextConfig = {
  poweredByHeader: false,
  // Image Docker : un serveur autonome (NEXT_OUTPUT=standalone). Vercel et ExtraOrbital n'en ont pas besoin.
  ...(process.env.NEXT_OUTPUT === 'standalone' ? { output: 'standalone' as const } : {}),
  // Les pièces jointes de la Communauté passent par une action serveur : 4 Mo au plus, sous la limite de l'hébergeur.
  experimental: { serverActions: { bodySizeLimit: '4.5mb' } },
  agentRules: false,
  serverExternalPackages: ['@electric-sql/pglite'],
  // Le schéma est lu au démarrage en ligne : il doit partir avec les fonctions.
  outputFileTracingIncludes: { '/**': ['./db/schema.sql'] },
  async rewrites() {
    return [{ source: '/favicon.ico', destination: '/api/marque/icone' }];
  },
  async headers() {
    return [
      { source: '/:path*', headers: securite },
      // Les pages de l'espace sont propres à chaque membre : jamais en cache partagé.
      { source: '/((?!_next/static|.*\\.(?:avif|webp|jpg|png|svg)$).*)', headers: [{ key: 'Cache-Control', value: 'private, no-store' }] },
      // Les images du site restent en mémoire du navigateur : elles ne se rechargent pas à chaque page.
      { source: '/:fichier((?!api/).*\\.(?:avif|webp|jpg|png)$)', headers: [{ key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=2592000' }] },
    ];
  },
};

export default config;
