import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { and, eq } from 'drizzle-orm';
import { adminAuth } from '../../src/lib/firebase-admin.ts';
import { db } from '../../src/db/index.ts';
import { users, workspaceMembers, workspaces, platformCatalog } from '../../src/db/schema.ts';
import { hasPermission, type WorkspaceRole, type ROLE_PERMISSIONS } from '../../src/lib/constants.ts';
import { DEFAULT_PLATFORM_CATALOG } from '../../src/lib/platforms.ts';

import { verifySessionToken } from '../services/security/cryptoAuth.ts';

export interface AppUser {
  id: string;
  uid: string;
  email: string;
  fullName: string | null;
  avatarUrl: string | null;
  phone?: string | null;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  primaryRole: string;
}

export interface WorkspaceContext {
  workspaceId: string;
  workspaceName: string;
  role: WorkspaceRole;
  status: string;
}

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  appUser?: AppUser;
  workspace?: WorkspaceContext;
}

function slugifyWorkspace(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${base || 'workspace'}-${rand}`;
}

export async function ensureGlobalPlatformCatalog(): Promise<void> {
  try {
    const existing = await db.select({ id: platformCatalog.id }).from(platformCatalog).limit(1);
    if (existing.length > 0) return;
    await db.insert(platformCatalog).values(
      DEFAULT_PLATFORM_CATALOG.map((p) => ({
        ...p,
        workspaceId: null,
      })),
    );
  } catch (error) {
    console.error('Failed to seed global platform catalog:', error);
  }
}

export async function upsertUserFromToken(token: DecodedIdToken): Promise<AppUser> {
  const email = token.email ?? `${token.uid}@users.invalid`;
  const fullName = token.name ?? null;
  const avatarUrl = token.picture ?? null;

  try {
    const [row] = await db
      .insert(users)
      .values({
        uid: token.uid,
        email,
        fullName,
        avatarUrl,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          fullName: fullName ?? undefined,
          avatarUrl: avatarUrl ?? undefined,
          updatedAt: new Date(),
        },
      })
      .returning();

    return {
      id: row.id,
      uid: row.uid,
      email: row.email,
      fullName: row.fullName,
      avatarUrl: row.avatarUrl,
      phone: row.phone,
      emailVerified: row.emailVerified,
      phoneVerified: row.phoneVerified,
      primaryRole: row.primaryRole,
    };
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Unable to synchronize user account.', { cause: error });
  }
}

export async function ensureDefaultWorkspaceForUser(user: AppUser): Promise<WorkspaceContext> {
  try {
    const existing = await db
      .select({
        workspaceId: workspaces.id,
        workspaceName: workspaces.name,
        role: workspaceMembers.role,
        status: workspaceMembers.status,
      })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
      .where(and(eq(workspaceMembers.userId, user.id), eq(workspaceMembers.status, 'active')))
      .limit(1);

    if (existing.length > 0) {
      return {
        workspaceId: existing[0].workspaceId,
        workspaceName: existing[0].workspaceName,
        role: existing[0].role as WorkspaceRole,
        status: existing[0].status,
      };
    }

    const wsName = user.fullName ? `${user.fullName.split(' ')[0]}'s Workspace` : 'My Recruiting Workspace';
    const [ws] = await db
      .insert(workspaces)
      .values({
        name: wsName,
        slug: slugifyWorkspace(wsName),
        organizationType: 'Company',
        country: 'United States',
        contactEmail: user.email,
        createdBy: user.id,
      })
      .returning();

    await db.insert(workspaceMembers).values({
      workspaceId: ws.id,
      userId: user.id,
      role: 'OWNER',
      status: 'active',
    });

    return {
      workspaceId: ws.id,
      workspaceName: ws.name,
      role: 'OWNER',
      status: 'active',
    };
  } catch (error) {
    console.error('Default workspace creation failed:', error);
    throw new Error('Unable to load workspace.', { cause: error });
  }
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication token is missing.' });
    return;
  }

  try {
    // 1) Support EasyHiring HMAC-SHA256 signed session tokens (corporate email+password & applicant OTP/password)
    if (token.startsWith('eh1.')) {
      const payload = verifySessionToken(token);
      if (!payload) {
        res.status(401).json({ error: 'Your session expired or is invalid. Please sign in again.' });
        return;
      }
      const [row] = await db.select().from(users).where(eq(users.id, payload.sub)).limit(1);
      if (!row) {
        res.status(401).json({ error: 'User account not found.' });
        return;
      }
      req.appUser = {
        id: row.id,
        uid: row.uid,
        email: row.email,
        fullName: row.fullName,
        avatarUrl: row.avatarUrl,
        phone: row.phone,
        emailVerified: row.emailVerified,
        phoneVerified: row.phoneVerified,
        primaryRole: row.primaryRole,
      };
      next();
      return;
    }

    // 2) Support Firebase Authentication ID tokens (Google Sign-In & existing accounts)
    const decoded = await adminAuth.verifyIdToken(token);
    req.firebaseUser = decoded;
    req.appUser = await upsertUserFromToken(decoded);
    next();
  } catch (error) {
    console.error('Token verification failed:', error instanceof Error ? error.message : 'unknown');
    res.status(401).json({ error: 'Your session expired or is invalid. Please sign in again.' });
  }
};

export const requireApplicantRole = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  if (!req.appUser) {
    res.status(401).json({ error: 'Applicant sign-in required.' });
    return;
  }
  next();
};

export const requireCompanyPortal = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  if (!req.appUser) {
    res.status(401).json({ error: 'Company account sign-in required.' });
    return;
  }
  // Never allow pure APPLICANT accounts into company workspace endpoints without explicit membership
  if (req.appUser.primaryRole === 'APPLICANT') {
    res.status(403).json({
      error: 'Applicant accounts cannot access the company recruitment portal.',
    });
    return;
  }
  next();
};

export const requireWorkspace = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  if (!req.appUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  try {
    const requestedWorkspaceId =
      (req.params.workspaceId as string | undefined) ||
      (req.headers['x-workspace-id'] as string | undefined);

    if (requestedWorkspaceId) {
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!uuidRegex.test(requestedWorkspaceId)) {
        res.status(400).json({ error: 'Invalid workspace identifier.' });
        return;
      }

      const [membership] = await db
        .select({
          workspaceId: workspaces.id,
          workspaceName: workspaces.name,
          role: workspaceMembers.role,
          status: workspaceMembers.status,
        })
        .from(workspaceMembers)
        .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
        .where(
          and(
            eq(workspaceMembers.workspaceId, requestedWorkspaceId),
            eq(workspaceMembers.userId, req.appUser.id),
          ),
        )
        .limit(1);

      if (!membership || membership.status !== 'active') {
        res.status(403).json({ error: 'You do not have access to this workspace.' });
        return;
      }

      req.workspace = {
        workspaceId: membership.workspaceId,
        workspaceName: membership.workspaceName,
        role: membership.role as WorkspaceRole,
        status: membership.status,
      };
      next();
      return;
    }

    // Prevent pure applicant accounts from auto-spawning a company workspace
    if (req.appUser.primaryRole === 'APPLICANT') {
      res.status(403).json({ error: 'Applicant accounts cannot access company workspaces.' });
      return;
    }

    req.workspace = await ensureDefaultWorkspaceForUser(req.appUser);
    next();
  } catch (error) {
    console.error('Workspace resolution failed:', error);
    res.status(500).json({ error: 'Unable to verify workspace access.' });
  }
};

export const optionalWorkspace = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  if (!req.appUser) {
    next();
    return;
  }

  try {
    const requestedWorkspaceId =
      (req.params.workspaceId as string | undefined) ||
      (req.headers['x-workspace-id'] as string | undefined);

    if (requestedWorkspaceId) {
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!uuidRegex.test(requestedWorkspaceId)) {
        res.status(400).json({ error: 'Invalid workspace identifier.' });
        return;
      }

      const [membership] = await db
        .select({
          workspaceId: workspaces.id,
          workspaceName: workspaces.name,
          role: workspaceMembers.role,
          status: workspaceMembers.status,
        })
        .from(workspaceMembers)
        .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
        .where(
          and(
            eq(workspaceMembers.workspaceId, requestedWorkspaceId),
            eq(workspaceMembers.userId, req.appUser.id),
          ),
        )
        .limit(1);

      if (membership && membership.status === 'active') {
        req.workspace = {
          workspaceId: membership.workspaceId,
          workspaceName: membership.workspaceName,
          role: membership.role as WorkspaceRole,
          status: membership.status,
        };
      }
      next();
      return;
    }

    // Pure applicant accounts do not spawn or bind to a company workspace
    if (req.appUser.primaryRole === 'APPLICANT') {
      next();
      return;
    }

    req.workspace = await ensureDefaultWorkspaceForUser(req.appUser);
    next();
  } catch (error) {
    console.error('Optional workspace resolution failed:', error);
    next();
  }
};

export function requirePermission(permission: keyof (typeof ROLE_PERMISSIONS)['OWNER']) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.workspace) {
      res.status(403).json({ error: 'Workspace context is required.' });
      return;
    }
    if (!hasPermission(req.workspace.role, permission)) {
      res.status(403).json({ error: 'Your workspace role does not permit this action.' });
      return;
    }
    next();
  };
}
