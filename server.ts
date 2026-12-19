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
  console.error('Unhandled server error:', err instanceof Error ? err.message : err);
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
