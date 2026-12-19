import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

const hasDatabaseConfig = Boolean(
  process.env['DATABASE_URL'] || (process.env['SQL_HOST'] && process.env['SQL_DB_NAME']),
);

export const isDatabaseConfigured = hasDatabaseConfig;

function buildPoolConfig(): ConstructorParameters<typeof Pool>[0] | null {
  const max = process.env['VERCEL'] ? 3 : 10;
  const base = {
    max,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 15000,
  };

  const databaseUrl = process.env['DATABASE_URL']?.trim();
  if (databaseUrl) {
    try {
      const parsed = new URL(databaseUrl);
      const sslmode = parsed.searchParams.get('sslmode')?.toLowerCase();
      const host = parsed.hostname.toLowerCase();
      const isManagedSsl =
        host.includes('supabase') ||
        host.includes('neon.tech') ||
        host.includes('pooler') ||
        sslmode === 'require' ||
        sslmode === 'no-verify' ||
        sslmode === 'prefer';

      if (sslmode === 'verify-full') {
        return { ...base, connectionString: databaseUrl, ssl: { rejectUnauthorized: true } };
      }
      if (isManagedSsl) {
        // Strip sslmode from URL so pg-connection-string v2 does not override ssl with verify-full
        parsed.searchParams.delete('sslmode');
        return { ...base, connectionString: parsed.toString(), ssl: { rejectUnauthorized: false } };
      }
      return { ...base, connectionString: databaseUrl };
    } catch {
      return { ...base, connectionString: databaseUrl };
    }
  }

  if (process.env['SQL_HOST'] && process.env['SQL_DB_NAME']) {
    const host = process.env['SQL_HOST'].trim();
    const port = Number(process.env['SQL_PORT'] || 5432);
    const useSsl = host.toLowerCase().includes('supabase') || process.env['SQL_SSL'] === 'true';
    return {
      ...base,
      host,
      port: Number.isFinite(port) ? port : 5432,
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
    };
  }

  return null;
}

export const createPool = () => {
  if (!hasDatabaseConfig) {
    return null;
  }
  if (!global._postgresPool) {
    const config = buildPoolConfig();
    if (!config) return null;
    global._postgresPool = new Pool(config);

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

function createChainableQuery(resolveValue: unknown = []): unknown {
  const target = () => undefined;
  const proxy: unknown = new Proxy(target, {
    get(_t, prop) {
      if (prop === 'then') {
        return (onFulfilled?: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) =>
          Promise.resolve(resolveValue).then(onFulfilled, onRejected);
      }
      if (prop === 'catch') {
        return (onRejected?: (e: unknown) => unknown) => Promise.resolve(resolveValue).catch(onRejected);
      }
      if (prop === 'finally') {
        return (onFinally?: () => void) => Promise.resolve(resolveValue).finally(onFinally);
      }
      if (prop === Symbol.toStringTag) {
        return 'Promise';
      }
      return () => proxy;
    },
    apply() {
      return proxy;
    },
  });
  return proxy;
}

function createMockDb(): NodePgDatabase<typeof schema> {
  const noOpQuery = {
    findMany: async () => [],
    findFirst: async () => null,
    findUnique: async () => null,
    create: async (d?: { data?: unknown }) => d?.data ?? {},
    update: async (d?: { data?: unknown }) => d?.data ?? {},
    delete: async () => ({}),
  };

  const mock = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === 'query') {
          return new Proxy({}, { get: () => noOpQuery });
        }
        if (prop === 'execute') {
          return async () => ({ rows: [] });
        }
        if (prop === 'transaction') {
          return async (fn: (tx: NodePgDatabase<typeof schema>) => Promise<unknown>) => fn(mock as NodePgDatabase<typeof schema>);
        }
        if (prop === '$count') {
          return async () => 0;
        }
        return () => createChainableQuery([]);
      },
    },
  );

  return mock as NodePgDatabase<typeof schema>;
}

let db: NodePgDatabase<typeof schema>;
try {
  const pool = createPool();
  if (!pool) {
    console.warn('[AI Studio] Database not connected — using mock');
    db = createMockDb();
  } else {
    db = drizzle(pool, { schema });
  }
} catch {
  console.warn('[AI Studio] Database not connected — using mock');
  db = createMockDb();
}

export { db };
