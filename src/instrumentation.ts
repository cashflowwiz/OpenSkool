// Au démarrage d'un serveur qui tourne en continu (next start, Docker, next dev) : l'exécutant des tâches différées
// du studio passe toutes les 10 secondes. Sur un hébergeur sans processus permanent (Vercel, ExtraOrbital), la route
// /api/cron le remplace : un minuteur y serait figé au milieu d'une tâche, avec ses verrous.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.STUDIO_TACHES === 'off' || process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) return;
  const g = globalThis as unknown as { __ticTaches?: ReturnType<typeof setInterval> };
  if (g.__ticTaches) return;
  const { passage } = await import('./lib/studio/taches');
  g.__ticTaches = setInterval(() => {
    passage().catch((e) => console.error('[taches]', (e as Error).message));
  }, 10_000);
  g.__ticTaches.unref?.();
}
