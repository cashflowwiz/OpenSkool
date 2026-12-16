// L'accès à la base. En ligne : Postgres par DATABASE_URL ou POSTGRES_URL (celle qu'ExtraOrbital pose).
// Sinon : une base Postgres locale embarquée (PGlite, dans .data/), pour travailler et tester sans rien installer.
// Le schéma s'applique tout seul au démarrage quand il a changé (sous verrou en ligne). Tant que le site n'est pas
// installé, un code d'installation est tiré et écrit dans le journal (src/lib/installation.ts).
// Toutes les requêtes sont paramétrées ($1, $2…) : aucune valeur n'est jamais collée dans le SQL.
import 'server-only';
import { mkdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

type Row = Record<string, unknown>;
interface Moteur {
  query<T = Row>(text: string, params?: unknown[]): Promise<T[]>;
  exec(text: string): Promise<void>;
  tx<T>(fn: (q: Moteur['query']) => Promise<T>): Promise<T>;
}

const g = globalThis as unknown as { __db?: Promise<Moteur> };

async function moteurPostgres(url: string): Promise<Moteur> {
  const { default: postgres } = await import('postgres');
  // prepare:false : le pooler de Supabase (mode transaction) refuse les requêtes préparées.
  const sql = postgres(url, { prepare: false, max: 5, idle_timeout: 20, connect_timeout: 10 });
  const query = async <T,>(text: string, params: unknown[] = []) =>
    (await sql.unsafe(text, params as never[])) as unknown as T[];
  const m: Moteur = {
    query,
    exec: async (text) => { await sql.unsafe(text).simple(); },
    tx: (fn) => sql.begin((t) => fn(async <T,>(text: string, params: unknown[] = []) =>
      (await t.unsafe(text, params as never[])) as unknown as T[])) as never,
  };
  await mettreAJour(sql);
  return m;
}

// Applique le schéma s'il a changé depuis la dernière fois, puis le premier démarrage, sous un verrou
// de transaction : plusieurs instances qui démarrent ensemble ne le font qu'une fois.
async function mettreAJour(sql: import('postgres').Sql): Promise<void> {
  const schema = readFileSync(join(process.cwd(), 'db', 'schema.sql'), 'utf8');
  const version = createHash('sha256').update(schema).digest('hex').slice(0, 16);
  const deja = await sql.unsafe(`select valeur from meta where cle = 'schema'`).catch(() => []);
  if ((deja as unknown as { valeur: string }[])[0]?.valeur === version) return;
  const { preparerInstallation } = await import('./installation');
  await sql.begin(async (t) => {
    await t.unsafe(`select pg_advisory_xact_lock(7240101)`);
    await t.unsafe(schema).simple();
    await preparerInstallation(async <T,>(text: string, params: unknown[] = []) =>
      (await t.unsafe(text, params as never[])) as unknown as T[], false);
    await t.unsafe(`insert into meta (cle, valeur) values ('schema', $1) on conflict (cle) do update set valeur = excluded.valeur`, [version]);
  });
}

async function moteurLocal(): Promise<Moteur> {
  const { PGlite } = await import('@electric-sql/pglite');
  const dossier = process.env.PGLITE_DIR || join(process.cwd(), '.data', 'pglite');
  if (dossier !== ':memory:') mkdirSync(dossier, { recursive: true });
  const db = await PGlite.create(dossier === ':memory:' ? undefined : dossier);
  await db.exec(readFileSync(join(process.cwd(), 'db', 'schema.sql'), 'utf8'));
  const query = async <T,>(text: string, params: unknown[] = []) => (await db.query<T>(text, params)).rows;
  if (!process.env.PGLITE_DIR?.includes(':memory:')) {
    const { preparerInstallation } = await import('./installation');
    await preparerInstallation(query, true);
  }
  return {
    query,
    exec: async (text) => { await db.exec(text); },
    tx: (fn) => db.transaction((t) => fn(async <T,>(text: string, params: unknown[] = []) =>
      (await t.query<T>(text, params)).rows)),
  };
}

function moteur(): Promise<Moteur> {
  if (!g.__db) {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!url && process.env.NODE_ENV === 'production' && !process.env.ALLOW_LOCAL_DB) {
      throw new Error('DATABASE_URL or POSTGRES_URL is missing: the local test database is not used in production.');
    }
    g.__db = url ? moteurPostgres(url) : moteurLocal();
    g.__db.catch(() => { g.__db = undefined; });
  }
  return g.__db;
}

export async function q<T = Row>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await moteur()).query<T>(text, params);
}

export async function one<T = Row>(text: string, params: unknown[] = []): Promise<T | null> {
  return (await q<T>(text, params))[0] ?? null;
}

export async function tx<T>(fn: (query: <R = Row>(text: string, params?: unknown[]) => Promise<R[]>) => Promise<T>): Promise<T> {
  return (await moteur()).tx(fn as never) as Promise<T>;
}

export async function appliquerSchema(): Promise<void> {
  await (await moteur()).exec(readFileSync(join(process.cwd(), 'db', 'schema.sql'), 'utf8'));
}

export function num(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}
