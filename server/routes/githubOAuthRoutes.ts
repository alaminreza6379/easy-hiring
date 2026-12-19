import crypto from 'node:crypto';
import { Router } from 'express';
import {
  GITHUB_SESSION_COOKIE,
  GITHUB_STATE_COOKIE,
  consumeGithubOAuthState,
  createGithubOAuthState,
  deleteGithubSession,
  getGithubRedirectUri,
  getGithubSession,
  isAllowedRequestOrigin,
  renderGithubOAuthCallbackHtml,
  saveGithubSession,
} from '../services/codeIntel/githubOAuth.ts';

export const githubOAuthRouter = Router();

const COOKIE_OPTS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
};

githubOAuthRouter.get('/api/auth/github/url', (req, res) => {
  const clientId = process.env['GITHUB_CLIENT_ID']?.trim();
  if (!clientId) {
    res.status(400).json({
      configured: false,
      error: 'GitHub OAuth is not configured yet. Add GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in Settings > Secrets, or analyze a public GitHub URL directly.',
    });
    return;
  }

  // Default strictly read-only public access; private repos require explicit opt-in query param
  const includePrivate = req.query.includePrivate === 'true';
  const scope = includePrivate ? 'read:user repo' : 'read:user public_repo';
  const { state, nonce } = createGithubOAuthState(includePrivate);

  res.cookie(GITHUB_STATE_COOKIE, nonce, {
    ...COOKIE_OPTS,
    path: '/auth/github/callback',
    maxAge: 10 * 60 * 1000,
  });

  const redirectUri = getGithubRedirectUri();
  const authUrl = new URL('https://github.com/login/oauth/authorize');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('scope', scope);
  authUrl.searchParams.set('state', state);

  res.json({ configured: true, url: authUrl.toString(), redirectUri });
});

async function handleGithubCallback(req: Parameters<Parameters<typeof githubOAuthRouter.get>[1]>[0], res: Parameters<Parameters<typeof githubOAuthRouter.get>[1]>[1]) {
  const code = typeof req.query.code === 'string' ? req.query.code : undefined;
  const state = typeof req.query.state === 'string' ? req.query.state : undefined;
  const cookieNonce = typeof req.cookies?.[GITHUB_STATE_COOKIE] === 'string' ? req.cookies[GITHUB_STATE_COOKIE] : undefined;

  res.clearCookie(GITHUB_STATE_COOKIE, {
    ...COOKIE_OPTS,
    path: '/auth/github/callback',
  });

  const stateCheck = consumeGithubOAuthState(state, cookieNonce);
  if (!stateCheck.valid || !code) {
    res.status(400).setHeader('Content-Type', 'text/html; charset=utf-8').send(
      renderGithubOAuthCallbackHtml(false, 'Authorization state expired or invalid. Please retry.'),
    );
    return;
  }

  const clientId = process.env['GITHUB_CLIENT_ID']?.trim();
  const clientSecret = process.env['GITHUB_CLIENT_SECRET']?.trim();
  if (!clientId || !clientSecret) {
    res.status(500).setHeader('Content-Type', 'text/html; charset=utf-8').send(
      renderGithubOAuthCallbackHtml(false, 'GitHub OAuth credentials are not configured on the server.'),
    );
    return;
  }

  try {
    const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: getGithubRedirectUri(),
      }),
    });

    const tokenJson = (await tokenRes.json().catch(() => ({}))) as { access_token?: string; error?: string };
    if (!tokenRes.ok || !tokenJson.access_token) {
      res.status(400).setHeader('Content-Type', 'text/html; charset=utf-8').send(
        renderGithubOAuthCallbackHtml(false, tokenJson.error || 'Unable to exchange authorization code.'),
      );
      return;
    }

    const userRes = await fetch('https://api.github.com/user', {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${tokenJson.access_token}`,
        'User-Agent': 'EasyHiring-CodeIntelligence/1.0',
      },
    });
    const ghUser = (await userRes.json().catch(() => ({}))) as { login?: string };

    const sessionId = crypto.randomBytes(32).toString('hex');
    saveGithubSession(sessionId, {
      accessToken: tokenJson.access_token,
      githubUsername: ghUser.login || 'github-user',
      includePrivate: stateCheck.includePrivate,
    });

    res.cookie(GITHUB_SESSION_COOKIE, sessionId, {
      ...COOKIE_OPTS,
      path: '/',
      maxAge: 24 * 60 * 60 * 1000,
    });

    res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').send(
      renderGithubOAuthCallbackHtml(true),
    );
  } catch (err) {
    console.error('GitHub OAuth callback error:', err instanceof Error ? err.message : err);
    res.status(500).setHeader('Content-Type', 'text/html; charset=utf-8').send(
      renderGithubOAuthCallbackHtml(false, 'Unable to reach GitHub right now.'),
    );
  }
}

// Register both with and without trailing slash per OAuth specification
githubOAuthRouter.get('/auth/github/callback', handleGithubCallback);
githubOAuthRouter.get('/auth/github/callback/', handleGithubCallback);

githubOAuthRouter.get('/api/auth/github/status', (req, res) => {
  const configured = Boolean(process.env['GITHUB_CLIENT_ID'] && process.env['GITHUB_CLIENT_SECRET']);
  const sessionId = typeof req.cookies?.[GITHUB_SESSION_COOKIE] === 'string' ? req.cookies[GITHUB_SESSION_COOKIE] : undefined;
  const session = getGithubSession(sessionId);
  res.json({
    configured,
    connected: Boolean(session),
    githubUsername: session?.githubUsername ?? null,
    includePrivate: session?.includePrivate ?? false,
    redirectUri: getGithubRedirectUri(),
  });
});

githubOAuthRouter.get('/api/auth/github/repos', async (req, res) => {
  const sessionId = typeof req.cookies?.[GITHUB_SESSION_COOKIE] === 'string' ? req.cookies[GITHUB_SESSION_COOKIE] : undefined;
  const session = getGithubSession(sessionId);
  if (!session) {
    res.status(401).json({ error: 'GitHub OAuth session not connected.' });
    return;
  }

  try {
    const repoRes = await fetch('https://api.github.com/user/repos?sort=updated&per_page=30&affiliation=owner,collaborator', {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${session.accessToken}`,
        'User-Agent': 'EasyHiring-CodeIntelligence/1.0',
      },
    });
    if (!repoRes.ok) {
      res.status(400).json({ error: `Unable to load GitHub repositories (HTTP ${repoRes.status}).` });
      return;
    }
    const raw = (await repoRes.json()) as {
      id: number;
      name: string;
      full_name: string;
      html_url: string;
      description: string | null;
      language: string | null;
      private: boolean;
      default_branch: string;
    }[];
    // Never return raw OAuth access tokens to the client
    res.json({
      repos: raw.map((r) => ({
        id: r.id,
        name: r.name,
        fullName: r.full_name,
        url: r.html_url,
        description: r.description,
        language: r.language,
        isPrivate: r.private,
        defaultBranch: r.default_branch,
      })),
    });
  } catch {
    res.status(500).json({ error: 'Unable to fetch repositories from GitHub.' });
  }
});

githubOAuthRouter.post('/api/auth/github/logout', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Cross-origin logout request rejected.' });
    return;
  }
  const sessionId = typeof req.cookies?.[GITHUB_SESSION_COOKIE] === 'string' ? req.cookies[GITHUB_SESSION_COOKIE] : undefined;
  deleteGithubSession(sessionId);
  res.clearCookie(GITHUB_SESSION_COOKIE, { ...COOKIE_OPTS, path: '/' });
  res.json({ disconnected: true });
});
