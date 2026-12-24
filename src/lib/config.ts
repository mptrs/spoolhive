import type { Inventory } from './types';

export interface RepoRef {
  owner: string;
  repo: string;
  branch: string;
  path: string;
}

const OVERRIDE_KEY = 'fm.repo';
const TOKEN_KEY = 'fm.token';

export const DATA_PATH = 'data/inventory.json';

declare const __APP_VERSION__: string;

/** The release this build belongs to, such as "1.4.0", or "dev" outside a deploy. */
export const APP_VERSION = __APP_VERSION__;

/** A browser can block storage outright, and then even reading throws. The app still works for this visit. */
function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string): void {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    /* blocked or full: it lasts until the page closes */
  }
}

/**
 * A GitHub Pages project site is served from https://<owner>.github.io/<repo>/,
 * so the app can work out which repo it lives in without being told. Anything
 * else (local dev, a custom domain) falls back to build-time env or a manual
 * override the user can set on the Sync screen.
 */
export function detectRepo(): RepoRef | null {
  const stored = readStored(OVERRIDE_KEY);
  if (stored) {
    try {
      const parsed = JSON.parse(stored) as Partial<RepoRef> | null;
      if (parsed?.owner && parsed.repo) {
        return { owner: parsed.owner, repo: parsed.repo, branch: parsed.branch || 'main', path: parsed.path || DATA_PATH };
      }
    } catch {
      /* fall through to detection */
    }
  }

  const envOwner = import.meta.env.VITE_GH_OWNER as string | undefined;
  const envRepo = import.meta.env.VITE_GH_REPO as string | undefined;
  if (envOwner && envRepo) {
    return { owner: envOwner, repo: envRepo, branch: 'main', path: DATA_PATH };
  }

  const match = /^([\w-]+)\.github\.io$/.exec(location.hostname);
  if (match) {
    const segments = location.pathname.split('/').filter(Boolean);
    const owner = match[1];
    // A user site (owner.github.io) keeps its data in the same repo.
    const repo = segments.length > 0 ? segments[0] : `${owner}.github.io`;
    return { owner, repo, branch: 'main', path: DATA_PATH };
  }

  return null;
}

export function saveRepoOverride(ref: RepoRef | null): void {
  writeStored(OVERRIDE_KEY, ref ? JSON.stringify(ref) : '');
}

export function readToken(): string {
  return readStored(TOKEN_KEY) ?? '';
}

export function writeToken(token: string): void {
  writeStored(TOKEN_KEY, token);
}

export function emptyInventory(): Inventory {
  return {
    version: 1,
    printers: [],
    spools: [],
    emptySpools: 0,
    updatedAt: new Date().toISOString(),
  };
}
