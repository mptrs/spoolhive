import { useSyncExternalStore } from 'preact/compat';
import { parseInventory, reconcile, type Inventory } from './types';
import { detectRepo, emptyInventory, readToken, writeToken, type RepoRef } from './config';
import { ConflictError, MissingFileError, RefusedError, UnreachableError, fetchInventory, fetchInventoryAt, pushInventory } from './github';
import { mergeInventory } from './merge';
import { logChanges } from './history';

const CACHE_KEY = 'fm.cache';
const PUSH_DELAY_MS = 1500;
const RETRY_DELAY_MS = 30_000;
/** Coming back to an app left open: older than this, and it fetches again. */
const STALE_MS = 5 * 60_000;
const MAX_UNCONFIRMED = 10;
/** How often one push may merge and retry before it gives up and asks. */
const MAX_MERGES = 3;

export interface AppState {
  inv: Inventory;
  sha: string | null;
  repo: RepoRef | null;
  token: string;
  loading: boolean;
  /** Local edits that have not reached GitHub yet. */
  pending: number;
  syncing: boolean;
  lastSync: number | null;
  error: string | null;
  conflict: boolean;
  online: boolean;
  /**
   * `updatedAt` of saves that were sent without hearing back. If GitHub turns out
   * to have one of these, it is our own edit and must not be merged in twice.
   */
  unconfirmed: string[];
}

interface Cache {
  inv: Inventory;
  sha: string | null;
  pending: number;
  lastSync: number | null;
  unconfirmed?: string[];
}

function readCache(): Cache | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const cache = JSON.parse(raw) as Cache;
    return { ...cache, inv: parseInventory(cache.inv) };
  } catch {
    return null;
  }
}

function writeCache(state: AppState): void {
  try {
    const { inv, sha, pending, lastSync, unconfirmed } = state;
    const cache: Cache = { inv, sha, pending, lastSync, unconfirmed };
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    /* private mode, or the quota is full - the app still works for this session */
  }
}

const cached = readCache();

let state: AppState = {
  inv: cached?.inv ?? emptyInventory(),
  sha: cached?.sha ?? null,
  repo: detectRepo(),
  token: readToken(),
  loading: true,
  pending: cached?.pending ?? 0,
  syncing: false,
  lastSync: cached?.lastSync ?? null,
  error: null,
  conflict: false,
  online: navigator.onLine,
  unconfirmed: cached?.unconfirmed ?? [],
};

const listeners = new Set<() => void>();

function set(patch: Partial<AppState>, persist = false): void {
  state = { ...state, ...patch };
  if (persist) writeCache(state);
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function snapshot(): AppState {
  return state;
}

export function useApp(): AppState {
  return useSyncExternalStore(subscribe, snapshot);
}

export function getState(): AppState {
  return state;
}

export function canEdit(s: AppState = state): boolean {
  return Boolean(s.token && s.repo);
}

/** The one-glance state of syncing. A failure must never read as "Synced". */
export function syncStatus(s: AppState): { label: string; tone: string } {
  if (!s.online) return { label: 'Offline', tone: 'var(--faint)' };
  if (s.syncing) return { label: 'Saving', tone: 'var(--accent)' };
  if (s.error || s.conflict) return { label: 'Sync problem', tone: 'var(--red)' };
  if (s.pending > 0) return { label: `${s.pending} to push`, tone: 'var(--accent)' };
  return { label: 'Synced', tone: 'var(--green)' };
}

/** Applies a change locally, then pushes it to GitHub in the background. */
export function mutate(fn: (draft: Inventory) => void, message = 'Update inventory'): void {
  const next = structuredClone(state.inv);
  fn(next);
  reconcile(next);
  // Nothing really changed, such as marking an empty spool empty: no commit for that.
  if (JSON.stringify(next) === JSON.stringify(state.inv)) return;
  next.updatedAt = new Date().toISOString();
  logChanges(state.inv, next, next.updatedAt);
  set({ inv: next, pending: state.pending + 1, conflict: false }, true);
  schedulePush(message);
}

let pushTimer: ReturnType<typeof setTimeout> | undefined;
let pendingMessage = 'Update inventory';

function schedulePush(message: string, delay = PUSH_DELAY_MS): void {
  pendingMessage = message;
  if (!canEdit() || !state.online) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => void push(pendingMessage), delay);
}

export async function push(message = pendingMessage, merges = 0): Promise<void> {
  if (!canEdit() || state.syncing || state.pending === 0) return;
  const { repo, token } = state;
  if (!repo || !token) return;

  const attempted = state.pending;
  const sentAt = state.inv.updatedAt;
  const earlier = state.unconfirmed;
  const unconfirmed = [...earlier.filter((at) => at !== sentAt), sentAt].slice(-MAX_UNCONFIRMED);
  // Written down before sending: the app can be closed while the request is under way.
  set({ syncing: true, error: null, unconfirmed }, true);
  try {
    const sha = await pushInventory(repo, token, state.inv, state.sha, message);
    set(
      {
        sha,
        // Anything edited while the request was in flight still needs pushing.
        pending: Math.max(0, state.pending - attempted),
        syncing: false,
        lastSync: Date.now(),
        conflict: false,
        unconfirmed: [],
      },
      true,
    );
    if (state.pending > 0) schedulePush(pendingMessage);
  } catch (err) {
    const refused = err instanceof ConflictError || err instanceof RefusedError;
    // This attempt did not land, but an earlier one of the same edit still may have.
    if (refused) set({ unconfirmed: earlier }, true);
    if (err instanceof ConflictError) {
      // Another device pushed first: fold its changes in and try again.
      try {
        if (merges < MAX_MERGES && (await mergeWithRemote())) {
          set({ syncing: false });
          return push(message, merges + 1);
        }
      } catch (lost) {
        // The signal dropped halfway. That is no conflict, so do not suggest discarding anything.
        set({ syncing: false, error: (lost as Error).message });
        schedulePush(pendingMessage, RETRY_DELAY_MS);
        return;
      }
      set({ syncing: false, conflict: true, error: 'GitHub has a newer version of this file.' });
    } else {
      set({ syncing: false, error: err instanceof Error ? err.message : String(err) });
      // A refusal needs someone to look at it; bad signal just needs another try.
      if (!refused) schedulePush(pendingMessage, RETRY_DELAY_MS);
    }
  }
}

/**
 * Merges what GitHub has now into the local copy, using the version this copy
 * was last synced at as the common base. Returns false if that cannot be done,
 * so the caller falls back to asking. Throws when GitHub cannot be reached.
 */
async function mergeWithRemote(): Promise<boolean> {
  const { repo, token, sha: baseSha } = state;
  if (!repo) return false;
  const local = state.inv;
  try {
    const remote = await fetchInventory(repo, token || undefined);
    // GitHub has a save of ours whose answer got lost: only what came after it is new.
    const ours = state.unconfirmed.includes(remote.inventory.updatedAt);
    if (!ours && !baseSha) return false;
    const base = ours ? remote.inventory : await fetchInventoryAt(repo, baseSha as string, token || undefined);
    let merged = mergeInventory(base, local, remote.inventory);
    // Edits made while the merge was fetching sit on top of `local`.
    if (state.inv !== local) merged = mergeInventory(local, state.inv, merged);
    reconcile(merged);
    set({ inv: merged, sha: remote.sha, unconfirmed: [] }, true);
    return true;
  } catch (err) {
    if (err instanceof UnreachableError) throw err;
    return false;
  }
}

/** Pulls from GitHub, discarding local edits. Used to resolve a conflict. */
export async function pull({ discardLocal = false } = {}): Promise<void> {
  const { repo } = state;
  if (!repo) {
    set({ loading: false, error: 'Could not work out which GitHub repository to use.' });
    return;
  }
  if (state.syncing) return;
  if (state.pending > 0 && !discardLocal) {
    set({ loading: false });
    return;
  }

  const { inv: before, pending: discarded } = state;
  const done = { syncing: false, loading: false };
  set({ syncing: true, error: null });
  try {
    const { inventory, sha } = await fetchInventory(repo, state.token || undefined);
    // Edits made while this was loading sit on top of what came in.
    let inv = inventory;
    if (state.inv !== before) {
      inv = mergeInventory(before, state.inv, inventory);
      reconcile(inv);
    }
    const pending = Math.max(0, state.pending - discarded);
    set({ ...done, inv, sha, pending, lastSync: Date.now(), conflict: false, unconfirmed: [] }, true);
  } catch (err) {
    if (err instanceof MissingFileError) {
      // First run against a fresh repo: keep whatever is local and let the
      // first push create the file.
      set({ ...done, sha: null }, true);
    } else {
      set({ ...done, error: err instanceof Error ? err.message : String(err) });
    }
  }
  // A save that came up while this was busy had to wait for it.
  if (state.pending > 0 && !state.conflict) schedulePush(pendingMessage);
}

export function setToken(token: string): void {
  writeToken(token);
  set({ token });
  if (token && state.pending > 0) void push();
}

export function setRepo(repo: RepoRef | null): void {
  set({ repo });
}

export function init(): void {
  addEventListener('online', () => {
    set({ online: true });
    if (state.pending > 0) void push();
  });
  addEventListener('offline', () => set({ online: false }));
  // On a phone the app stays open for days: catch up when it comes back into view.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !state.online || state.conflict) return;
    if (state.pending > 0) void push();
    else if (Date.now() - (state.lastSync ?? 0) > STALE_MS) void pull();
  });
  void pull();
  // Edits left over from last time go up now, merging if GitHub moved on.
  if (state.pending > 0) void push();
}
