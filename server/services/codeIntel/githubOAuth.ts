import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 2000;

interface PendingStateEntry {
  nonceHash: string;
  includePrivate: boolean;
  expiresAt: number;
}

interface GithubSessionEntry {
  accessToken: string;
  githubUsername: string;
  includePrivate: boolean;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __ehGithubPendingStates?: Map<string, PendingStateEntry>;
  __ehGithubSessions?: Map<string, GithubSessionEntry>;
};

const pendingStates = (globalStore.__ehGithubPendingStates ??= new Map());
const githubSessions = (globalStore.__ehGithubSessions ??= new Map());

export const GITHUB_STATE_COOKIE = 'eh_gh_oauth_nonce';
export const GITHUB_SESSION_COOKIE = 'eh_gh_oauth_session';

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  try {
    return new URL(getAppUrl()).origin;
  } catch {
    return 'http://localhost:3000';
  }
}

export function isAllowedRequestOrigin(originHeader: string | undefined): boolean {
  return Boolean(originHeader && originHeader === getExpectedOrigin());
}

export function getGithubRedirectUri(): string {
  return `${getAppUrl()}/auth/github/callback`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createGithubOAuthState(includePrivate = false): { state: string; nonce: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    includePrivate,
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeGithubOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): { valid: boolean; includePrivate: boolean } {
  if (!incomingState || !cookieNonce) return { valid: false, includePrivate: false };
  const entry = pendingStates.get(incomingState);
  if (!entry) return { valid: false, includePrivate: false };
  pendingStates.delete(incomingState); // Single-use
  if (entry.expiresAt <= Date.now()) return { valid: false, includePrivate: false };

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  const match = expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);
  return { valid: match, includePrivate: entry.includePrivate };
}

export function saveGithubSession(sessionId: string, entry: Omit<GithubSessionEntry, 'expiresAt'>): void {
  const now = Date.now();
  for (const [key, val] of githubSessions.entries()) {
    if (val.expiresAt <= now) githubSessions.delete(key);
  }
  while (githubSessions.size >= MAX_SESSIONS) {
    const oldestKey = githubSessions.keys().next().value;
    if (!oldestKey) break;
    githubSessions.delete(oldestKey);
  }
  githubSessions.set(sessionId, { ...entry, expiresAt: now + SESSION_TTL_MS });
}

export function getGithubSession(sessionId: string | undefined): GithubSessionEntry | null {
  if (!sessionId) return null;
  const entry = githubSessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    githubSessions.delete(sessionId);
    return null;
  }
  return entry;
}

export function deleteGithubSession(sessionId: string | undefined): void {
  if (sessionId) githubSessions.delete(sessionId);
}

export function renderGithubOAuthCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS', provider: 'github' }
    : { type: 'OAUTH_AUTH_ERROR', provider: 'github', error: errorMessage || 'GitHub authorization failed' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'GitHub connected securely. This window will close automatically.'
    : 'GitHub connection could not be completed. You can close this window and try again.';

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>GitHub Connection</title></head>
  <body style="font-family: system-ui, sans-serif; padding: 24px; color: #101828;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/app/code-intelligence';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
