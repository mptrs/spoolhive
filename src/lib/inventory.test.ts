import { expect, test } from 'vitest';
import live from '../../data/inventory.json';
import { mergeInventory } from './merge';
import { parseInventory, reconcile, type HistoryEntry, type Inventory, type Spool } from './types';

const print = (id: string, grams: number, undone?: boolean): HistoryEntry => ({ id, at: `2026-01-0${id.length}`, kind: 'print', grams, ...(undone ? { undone } : {}) });
const inv = (remainingPct: number, history: HistoryEntry[] = [], patch: Partial<Spool> = {}): Inventory =>
  parseInventory({ printers: [{ id: 'p', amsUnits: 1, slotsPerUnit: 4 }], spools: [{ id: 'a', netWeightG: 1000, remainingPct, history, ...patch }] });
const level = (b: Inventory, l: Inventory, r: Inventory): number => mergeInventory(b, l, r).spools[0].remainingPct;

test('equal prints on two devices both count', () => {
  expect(level(inv(80), inv(75, [print('x', 50)]), inv(75, [print('yy', 50)]))).toBe(70);
});

test('the same print in both histories counts once', () => {
  expect(level(inv(80), inv(75, [print('x', 50)]), inv(75, [print('x', 50)]))).toBe(75);
  expect(level(inv(80), inv(70, [print('x', 50), print('yy', 50)]), inv(75, [print('x', 50)]))).toBe(70);
});

test('one print undone on both devices comes back once', () => {
  const undone = [print('x', 50, true)];
  expect(level(inv(75, [print('x', 50)]), inv(80, undone), inv(80, undone))).toBe(80);
});

test('a merged level stays between empty and full', () => {
  expect(level(inv(5), inv(0), inv(0))).toBe(0);
});

test('the real inventory passes through unchanged', () => {
  expect(parseInventory(live)).toEqual(live);
});

test('missing details are filled in, but nothing is dropped silently', () => {
  const [s] = parseInventory({ printers: [], spools: [{ id: 'a', remainingPct: null, history: [null] }] }).spools;
  expect(s).toMatchObject({ remainingPct: 100, netWeightG: 1000, location: { kind: 'storage' }, history: [] });
  for (const bad of [null, [], {}, { printers: [], spools: [{}] }, { printers: [], spools: [null] }, { version: 2, printers: [], spools: [] }, { printers: [], spools: [{ id: 'a' }, { id: 'a' }] }]) {
    expect(() => parseInventory(bad)).toThrow();
  }
});

test('a slot that is not a whole number is no place for a spool', () => {
  for (const slot of [NaN, 1.5, 0, 5]) {
    const i = inv(50);
    i.spools[0].location = { kind: 'ams', printer: 'p', slot };
    reconcile(i);
    expect(i.spools[0].location).toEqual({ kind: 'storage' });
  }
});
