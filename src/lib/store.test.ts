import { beforeEach, afterEach, expect, test, vi } from 'vitest';
import type { Inventory, Spool } from './types';

/** Just enough of the GitHub API to save, read and conflict like the real one. */
class FakeGitHub {
  blobs = new Map<string, string>();
  head = '';
  commits = 0;
  /** What to do with the next save: fail before it lands, or land and lose the answer. */
  nextPut: 'ok' | 'lost-request' | 'lost-answer' | 'forbidden' = 'ok';
  /** Contents above 1 MB come back empty. */
  large = false;
  hold: Promise<void> | null = null;
  failReads = false;

  constructor(inv: Inventory) {
    this.save(inv);
  }
  save(inv: Inventory): void {
    this.head = `sha${this.blobs.size}`;
    this.blobs.set(this.head, JSON.stringify(inv));
  }
  get inv(): Inventory {
    return JSON.parse(this.blobs.get(this.head)!) as Inventory;
  }
  fetch = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const encode = (s: string): string => Buffer.from(s).toString('base64');
    if (init.method === 'PUT') {
      const how = this.nextPut;
      this.nextPut = 'ok';
      if (how === 'lost-request') throw new TypeError('network');
      if (how === 'forbidden') return Response.json({}, { status: 403 });
      const body = JSON.parse(init.body as string) as { sha?: string; content: string };
      if (body.sha !== this.head) return Response.json({}, { status: 409 });
      this.save(JSON.parse(Buffer.from(body.content, 'base64').toString()) as Inventory);
      this.commits += 1;
      if (how === 'lost-answer') throw new TypeError('network');
      return Response.json({ content: { sha: this.head } });
    }
    if (this.failReads) throw new TypeError('network');
    const blob = /git\/blobs\/(.+)$/.exec(url);
    if (blob) return Response.json({ content: encode(this.blobs.get(blob[1])!) });
    const { head } = this;
    const content = this.large ? '' : encode(this.blobs.get(head)!);
    if (this.hold) await this.hold;
    return Response.json({ sha: head, content });
  };
}

const spool = (id: string, patch: Partial<Spool> = {}): Spool => ({
  id, brand: 'Bambu Lab', material: 'PLA', colorName: id, hex: '#112233', form: 'spool', mounted: false,
  netWeightG: 1000, remainingPct: 80, sealed: false, dryState: 'dry', location: { kind: 'storage' }, addedAt: '2026-01-01T00:00:00Z', ...patch,
});
const inventory = (): Inventory => ({
  version: 1,
  printers: [{ id: 'bee', name: 'Bee', model: 'P1S', amsUnits: 1, slotsPerUnit: 4 }],
  spools: [spool('a'), spool('b')],
  emptySpools: 2, resealBags: 3, updatedAt: '2026-01-01T00:00:00.000Z',
});

let gh: FakeGitHub;
let stored: Map<string, string>;

/** Starts the app the way a fresh page load would, with whatever this browser still has. */
async function open() {
  vi.resetModules();
  const store = await import('./store');
  const actions = await import('./actions');
  return { ...store, ...actions, level: (id: string) => store.getState().inv.spools.find((s) => s.id === id)?.remainingPct };
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-01T12:00:00Z') });
  gh = new FakeGitHub(inventory());
  stored = new Map([['fm.repo', '{"owner":"me","repo":"hive"}'], ['fm.token', 'test']]);
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => stored.set(k, v),
    removeItem: (k: string) => stored.delete(k),
  });
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('fetch', gh.fetch);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('an edit made while the first load is under way survives it, and is saved', async () => {
  const first = await open();
  await first.pull(); // leaves a cached copy
  const app = await open();
  let release = (): void => {};
  gh.hold = new Promise((r) => (release = r));
  const other = gh.inv;
  other.spools[1].remainingPct = 10;
  gh.save(other);
  const loading = app.pull();
  app.recordPrint('a', 100);
  await vi.advanceTimersByTimeAsync(2000); // its push comes up while the pull still runs
  release();
  await loading;
  expect(app.level('a')).toBe(70);
  expect(app.level('b')).toBe(10);
  await vi.advanceTimersByTimeAsync(2000);
  expect(gh.inv.spools[0].remainingPct).toBe(70);
  expect(app.getState().pending).toBe(0);
});

test('a save whose answer got lost is not counted twice', async () => {
  const app = await open();
  await app.pull();
  gh.nextPut = 'lost-answer';
  app.recordPrint('a', 100);
  app.setEmptySpools(3);
  await vi.advanceTimersByTimeAsync(2000);
  expect(app.getState().error).toBeTruthy();
  app.recordPrint('a', 50);
  await vi.advanceTimersByTimeAsync(2000);
  expect(gh.inv.spools[0].remainingPct).toBe(65);
  expect(gh.inv.emptySpools).toBe(3);
  expect(app.getState().pending).toBe(0);
});

test('that also holds after the app was closed in between', async () => {
  const app = await open();
  await app.pull();
  gh.nextPut = 'lost-answer';
  app.setEmptySpools(3);
  await vi.advanceTimersByTimeAsync(2000);
  vi.clearAllTimers();
  const again = await open();
  await again.push();
  expect(gh.inv.emptySpools).toBe(3);
});

test('a lost save under another device\'s newer one still counts its print once', async () => {
  const app = await open();
  await app.pull();
  gh.nextPut = 'lost-answer';
  app.recordPrint('a', 100);
  await vi.advanceTimersByTimeAsync(2000);
  const other = gh.inv;
  other.spools[0].remainingPct -= 5;
  other.updatedAt = 'other';
  gh.save(other);
  await app.push();
  expect(gh.inv.spools[0].remainingPct).toBe(65);
});

test('bad signal retries by itself, a refusal does not', async () => {
  const app = await open();
  await app.pull();
  gh.nextPut = 'lost-request';
  app.recordPrint('a', 100);
  await vi.advanceTimersByTimeAsync(2000);
  expect(app.syncStatus(app.getState()).label).toBe('Sync problem');
  await vi.advanceTimersByTimeAsync(31_000);
  expect(gh.commits).toBe(1);

  gh.nextPut = 'forbidden';
  app.recordPrint('a', 100);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(gh.commits).toBe(1);
  expect(app.getState().pending).toBe(1);
});

test('losing signal halfway through a merge is retried, not called a conflict', async () => {
  const app = await open();
  await app.pull();
  const other = gh.inv;
  other.spools[1].remainingPct = 10;
  gh.save(other);
  gh.failReads = true;
  app.recordPrint('a', 100);
  await vi.advanceTimersByTimeAsync(2000);
  expect(app.getState()).toMatchObject({ conflict: false, pending: 1 });
  gh.failReads = false;
  await vi.advanceTimersByTimeAsync(31_000);
  expect(gh.inv.spools.map((s) => s.remainingPct)).toEqual([70, 10]);
});

test('reads a file too large for the contents endpoint', async () => {
  gh.large = true;
  const app = await open();
  await app.pull();
  expect(app.getState().inv.spools).toHaveLength(2);
});

test('a change that changes nothing makes no commit', async () => {
  const app = await open();
  await app.pull();
  app.markEmpty('a');
  await vi.advanceTimersByTimeAsync(2000);
  app.markEmpty('a');
  await vi.advanceTimersByTimeAsync(2000);
  expect(gh.commits).toBe(1);
});

test('undoing a print that said more than the spool held gives back only what came off', async () => {
  const app = await open();
  await app.pull();
  app.recordPrint('a', 900);
  expect(app.level('a')).toBe(0);
  const print = app.getState().inv.spools[0].history!.find((e) => e.kind === 'print')!;
  app.undoPrint('a', print.id);
  expect(app.level('a')).toBe(80);
});

test('a broken local copy or blocked storage does not stop the app', async () => {
  stored.set('fm.cache', '{"inv":{"spools":7},"pending":2}');
  expect((await open()).getState().pending).toBe(0);
  vi.stubGlobal('localStorage', new Proxy({}, { get: () => { throw new Error('blocked'); } }));
  vi.stubGlobal('location', { hostname: 'me.github.io', pathname: '/hive/' });
  const app = await open();
  await app.pull();
  app.setToken('test');
  expect(app.getState().inv.spools).toHaveLength(2);
});
