import 'dotenv/config';
import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { workspaceRouter } from './server/routes/workspaceRoutes.ts';
import { candidateRouter } from './server/routes/candidateRoutes.ts';
import { ecosystemAuthRouter } from './server/routes/ecosystemAuthRoutes.ts';
import { publicJobsRouter } from './server/routes/publicJobsRoutes.ts';
import { applicantRouter } from './server/routes/applicantRoutes.ts';
import { assessmentRouter } from './server/routes/assessmentRoutes.ts';
import { companyPortalRouter } from './server/routes/companyPortalRoutes.ts';
import { githubOAuthRouter } from './server/routes/githubOAuthRoutes.ts';
import { intelligenceRouter } from './server/routes/intelligenceRoutes.ts';
import { talentFirstRouter } from './server/routes/talentFirstRoutes.ts';
import { ensureGlobalPlatformCatalog } from './server/middleware/auth.ts';
import { ensureEcosystemSeeded } from './server/services/assessments/seedEcosystem.ts';
import { sql } from 'drizzle-orm';
import { db, isDatabaseConfigured } from './src/db/index.ts';

const app = express();
const PORT = Number(process.env['PORT'] || 3000);
const isProduction = process.env['NODE_ENV'] === 'production';

app.set('trust proxy', 1);
app.use(cookieParser());
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));

// Security response headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Health & database connectivity check (exposes no secrets)
app.get('/api/health', async (_req, res) => {
  if (!isDatabaseConfigured) {
    res.json({ ok: true, databaseConfigured: false, databaseConnected: false });
    return;
  }
  try {
    await db.execute(sql`SELECT 1`);
    res.json({ ok: true, databaseConfigured: true, databaseConnected: true });
  } catch (err) {
    const pgErr = err as { code?: string; cause?: { code?: string }; message?: string };
    const code = pgErr?.code || pgErr?.cause?.code || 'DB_ERROR';
    console.error('Health check DB error:', code, pgErr?.message);
    res.status(503).json({ ok: false, databaseConfigured: true, databaseConnected: false, code });
  }
});

// Mount OAuth routes at root so /auth/github/callback and /api/auth/github/* resolve
app.use('/', githubOAuthRouter);

// Mount API routes (existing routes preserved + new ecosystem & intelligence routes)
app.use('/api', ecosystemAuthRouter);
app.use('/api', publicJobsRouter);
app.use('/api', applicantRouter);
app.use('/api', assessmentRouter);
app.use('/api', companyPortalRouter);
app.use('/api', workspaceRouter);
app.use('/api', candidateRouter);
app.use('/api', intelligenceRouter);
app.use('/api', talentFirstRouter);

// API 404 fallback
app.use('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Centralized error handler (runs on both local and Vercel serverless)
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const e = err as { code?: string; cause?: { code?: string; message?: string }; message?: string };
  const code = e?.code || e?.cause?.code;
  const rawMessage = e?.cause?.message || e?.message || String(err);
  console.error('Unhandled server error:', code || 'UNKNOWN', rawMessage);

  if (code === '42P01') {
    res.status(500).json({
      error: 'Database schema is missing required tables. Run drizzle-kit push against your Supabase database.',
      code,
    });
    return;
  }
  if (code === '28P01') {
    res.status(500).json({
      error: 'Database authentication failed. Check DATABASE_URL or SQL_USER/SQL_PASSWORD in Vercel.',
      code,
    });
    return;
  }
  if (
    code === 'SELF_SIGNED_CERT_IN_CHAIN' ||
    code === 'DEPTH_ZERO_SELF_SIGNED_CERT' ||
    code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE'
  ) {
    res.status(500).json({
      error: 'Database SSL handshake failed. Ensure DATABASE_URL uses the Supabase connection pooler.',
      code,
    });
    return;
  }
  if (code === 'ENOTFOUND' || code === 'ECONNREFUSED' || code === 'ETIMEDOUT' || code === 'EAI_AGAIN') {
    res.status(503).json({
      error: 'Unable to reach the database. For Vercel + Supabase, use the IPv4 Session/Transaction Pooler URL.',
      code,
    });
    return;
  }
  if (code === 'XX000' || rawMessage.toLowerCase().includes('tenant or user not found')) {
    res.status(500).json({
      error: 'Supabase rejected the connection string. Verify the pooler host and project user in DATABASE_URL.',
      code: code || 'SUPABASE_POOLER_ERROR',
    });
    return;
  }

  res.status(500).json({ error: 'An unexpected server error occurred.' });
});

async function startServer() {
  // Seed default platform catalog & engineering question bank lazily without blocking boot
  void ensureGlobalPlatformCatalog();
  void ensureEcosystemSeeded();

  if (isProduction) {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`EasyHiring server listening on http://localhost:${PORT}`);
  });
}

if (!process.env['VERCEL']) {
  startServer().catch((err) => {
    console.error('Failed to start EasyHiring server:', err);
    process.exit(1);
  });
}

export default app;
