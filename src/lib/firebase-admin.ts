import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import fs from 'node:fs';
import path from 'node:path';

function resolveProjectId(): string | undefined {
  const fromEnv =
    process.env['FIREBASE_PROJECT_ID']?.trim() ||
    process.env['GOOGLE_CLOUD_PROJECT']?.trim() ||
    process.env['VITE_FIREBASE_PROJECT_ID']?.trim();
  if (fromEnv) return fromEnv;

  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
      return parsed.projectId;
    }
  } catch (err) {
    console.warn('Unable to read firebase-applet-config.json:', err instanceof Error ? err.message : err);
  }
  return undefined;
}

const projectId = resolveProjectId();
const adminApp = getApps().length
  ? getApp()
  : initializeApp(projectId ? { projectId } : {});

export const adminAuth = getAuth(adminApp);
