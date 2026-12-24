import { locationText, type HistoryEntry, type HistoryKind, type Inventory, type Location, type Spool } from './types';
import { newId } from './util';

/** Enough to answer "did I already log that?" without the file growing forever. */
const MAX_ENTRIES = 200;

export function logEvent(spool: Spool, kind: HistoryKind, at: string, extra: Partial<HistoryEntry> = {}): HistoryEntry {
  const entry: HistoryEntry = { id: newId(), at, kind, ...extra };
  spool.history = [...(spool.history ?? []), entry].slice(-MAX_ENTRIES);
  return entry;
}

function sameLocation(a: Location, b: Location): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Writes down what a change did to each spool, by comparing before and after.
 * Runs after `reconcile`, so knock-on effects count too: a spool pushed out of
 * its slot by another one gets "taken out" without the screen having to say so.
 * Prints are the exception: only the action knows the grams, so it logs them.
 */
export function logChanges(before: Inventory, after: Inventory, at: string): void {
  const prev = new Map(before.spools.map((s) => [s.id, s]));
  for (const spool of after.spools) {
    const old = prev.get(spool.id);
    if (!old) {
      logEvent(spool, 'added', at);
      if (spool.location.kind !== 'storage') logEvent(spool, 'loaded', at, { location: spool.location });
      continue;
    }
    if (old.sealed && !spool.sealed) logEvent(spool, 'opened', at);
    if (!old.sealed && spool.sealed) logEvent(spool, 'sealed', at);
    if (!old.mounted && spool.mounted) logEvent(spool, 'mounted', at);
    if (!sameLocation(old.location, spool.location)) {
      if (spool.location.kind !== 'storage') logEvent(spool, 'loaded', at, { location: spool.location });
      else logEvent(spool, 'unloaded', at);
    }
    if (old.remainingPct > 0 && spool.remainingPct === 0) logEvent(spool, 'empty', at);
    if (!old.inBag && spool.inBag) logEvent(spool, 'bagged', at);
    if (old.inBag && !spool.inBag && spool.location.kind === 'storage') logEvent(spool, 'unbagged', at);
  }
}

/**
 * Both devices only ever add entries or mark a print undone, so the merge is
 * every entry from either side, undone if either side undid it.
 */
export function mergeHistory(local: HistoryEntry[] = [], remote: HistoryEntry[] = []): HistoryEntry[] {
  const byId = new Map<string, HistoryEntry>();
  for (const e of [...remote, ...local]) {
    const seen = byId.get(e.id);
    byId.set(e.id, seen ? { ...seen, ...e, undone: Boolean(seen.undone || e.undone) || undefined } : e);
  }
  return [...byId.values()].sort((a, b) => a.at.localeCompare(b.at)).slice(-MAX_ENTRIES);
}

/** What a print really took off the spool. */
export function usedGrams(e: HistoryEntry): number {
  return e.tookG ?? e.grams ?? 0;
}

export function lastPrint(spool: Spool): HistoryEntry | undefined {
  const h = spool.history ?? [];
  for (let i = h.length - 1; i >= 0; i--) if (h[i].kind === 'print' && !h[i].undone) return h[i];
  return undefined;
}

export function describeEntry(inv: Inventory, e: HistoryEntry): string {
  switch (e.kind) {
    case 'added':
      return 'Added';
    case 'print':
      return 'Print';
    case 'loaded':
      return e.location ? `Loaded into ${locationText(inv, e.location)}` : 'Loaded';
    case 'unloaded':
      return 'Taken out → Storage';
    case 'opened':
      return 'Opened';
    case 'sealed':
      return 'Marked sealed';
    case 'mounted':
      return 'Wound onto a reusable spool';
    case 'empty':
      return 'Ran out';
    case 'bagged':
      return 'Put in reseal bag';
    case 'unbagged':
      return 'Taken out of reseal bag';
  }
}

/** "Today 14:12", "Yesterday 09:30", "28 Nov 21:04". */
export function entryTime(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const days = Math.round((today - day) / 86_400_000);
  if (days === 0) return `Today ${time}`;
  if (days === 1) return `Yesterday ${time}`;
  const date = d.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
  });
  return `${date} ${time}`;
}
