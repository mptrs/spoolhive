export type DryState = 'dry' | 'needs-drying' | 'drying';

/** Where a spool physically is. `ams` slots are 1-based across all chained units. */
export type Location =
  | { kind: 'ams'; printer: string; slot: number }
  | { kind: 'direct'; printer: string }
  | { kind: 'storage'; where?: string };

export interface Printer {
  id: string;
  name: string;
  model: string;
  /** 0 means a single direct feed; otherwise the number of chained AMS units. */
  amsUnits: number;
  slotsPerUnit: number;
}

export interface Spool {
  id: string;
  brand: string;
  material: string;
  colorName: string;
  hex: string;
  /** Co-extruded or gradient filament: every colour in it, in order. */
  hexes?: string[];
  /** `refill` is spool-less filament; it needs an empty spool before it can be used. */
  form: 'spool' | 'refill';
  /** Only meaningful for refills: whether it is currently on a reusable spool. */
  mounted: boolean;
  netWeightG: number;
  /** Kept to a thousandth, so small prints add up. Show it through `wholePct`. */
  remainingPct: number;
  sealed: boolean;
  openedAt?: string;
  dryState: DryState;
  driedAt?: string;
  /** An opened spool kept in one of your resealable bags. Only possible in storage. */
  inBag?: boolean;
  location: Location;
  notes?: string;
  addedAt: string;
  /** What happened to this spool, oldest first. Older spools start without one. */
  history?: HistoryEntry[];
}

export type HistoryKind =
  | 'added'
  | 'print'
  | 'loaded'
  | 'unloaded'
  | 'opened'
  | 'sealed'
  | 'mounted'
  | 'empty'
  | 'bagged'
  | 'unbagged';

export interface HistoryEntry {
  id: string;
  at: string;
  kind: HistoryKind;
  /** `print`: the grams it used. */
  grams?: number;
  /** `print`: the grams left right after it. */
  leftG?: number;
  /** `loaded`: where it went. */
  location?: Location;
  /** `print`: taken back, and the grams added back on. */
  undone?: boolean;
}

export interface Inventory {
  version: 1;
  printers: Printer[];
  spools: Spool[];
  /** Reusable spools sitting empty, available for a refill. */
  emptySpools: number;
  /** How many resealable bags you own in total; which are in use follows from `Spool.inBag`. */
  resealBags?: number;
  updatedAt: string;
}

export interface CatalogEntry {
  brand: string;
  material: string;
  color: string;
  hex: string;
  hexes?: string[];
  source: string;
}

export function totalSlots(p: Printer): number {
  return p.amsUnits > 0 ? p.amsUnits * p.slotsPerUnit : 1;
}

export function slotLabel(p: Printer, slot: number): string {
  return p.amsUnits > 0 ? `A${slot}` : 'Direct';
}

export function locationText(inv: Inventory, loc: Location): string {
  if (loc.kind === 'storage') return loc.where ? `Storage · ${loc.where}` : 'Storage';
  const printer = inv.printers.find((p) => p.id === loc.printer);
  const name = printer?.name ?? 'Unknown printer';
  return loc.kind === 'ams' ? `${name} · A${loc.slot}` : name;
}

export function isLoaded(s: Spool): boolean {
  return s.location.kind !== 'storage';
}

/** A refill with no spool under it cannot be printed with. One that ran out needs nothing. */
export function needsSpool(s: Spool): boolean {
  return s.form === 'refill' && !s.mounted && s.remainingPct > 0;
}

/** Opened and nothing left on it. It stays in the inventory so Reorder still sees it. */
export function isEmpty(s: Spool): boolean {
  return !s.sealed && s.remainingPct === 0;
}

export function bagsInUse(inv: Inventory): number {
  return inv.spools.filter((s) => s.inBag).length;
}

export function freeBags(inv: Inventory): number {
  return Math.max(0, (inv.resealBags ?? 0) - bagsInUse(inv));
}

/** Only an opened spool on the shelf with filament left can go into a bag. */
export function canBag(s: Spool): boolean {
  return !s.sealed && s.location.kind === 'storage' && s.remainingPct > 0;
}

/** A level as people read it. Anything still on the spool is at least 1%, so only an empty one says 0. */
export function wholePct(pct: number): number {
  return pct > 0 ? Math.max(1, Math.round(pct)) : 0;
}

export function remainingGrams(s: Spool): number {
  return Math.round((s.netWeightG * s.remainingPct) / 100);
}

/**
 * Forces the inventory back into states that can exist in the real world.
 * Runs after every mutation, so no screen can leave a contradiction behind.
 *
 * The rules, and why:
 *  - A sealed spool is unopened, so it is full, dry, has no opened date, and
 *    cannot be in a printer. Loading or emptying one opens it first.
 *  - `mounted` only means anything for a refill, and a mounted refill is open.
 *  - A refill with no spool under it physically cannot be in a printer, and
 *    is still in its factory bag: it only gets opened by winding it onto a
 *    spool. One that ran out keeps its empty level so Reorder still sees it.
 *  - One slot holds one spool.
 *  - A resealable bag only holds an opened spool in storage; loading it into
 *    a printer, emptying it or it being factory-sealed frees the bag. You
 *    never own fewer bags than are in use.
 */
export function reconcile(inv: Inventory): void {
  inv.emptySpools = Math.max(0, Math.round(inv.emptySpools));

  for (const spool of inv.spools) {
    spool.remainingPct = Math.max(0, Math.min(100, Math.round(spool.remainingPct * 1000) / 1000));

    if (spool.form === 'spool') spool.mounted = false;

    // A refill wound onto a spool is out of its bag.
    if (spool.form === 'refill' && spool.mounted && spool.sealed) {
      spool.sealed = false;
      spool.openedAt = spool.openedAt ?? new Date().toISOString();
    }

    if (spool.form === 'refill' && !spool.mounted && spool.location.kind !== 'storage') {
      spool.location = { kind: 'storage' };
    }

    if (needsSpool(spool)) spool.sealed = true;

    if (spool.sealed) {
      spool.remainingPct = 100;
      spool.openedAt = undefined;
      spool.dryState = 'dry';
      if (spool.location.kind !== 'storage') spool.location = { kind: 'storage' };
    }
  }

  // A printer that no longer exists, or a slot beyond the current AMS size,
  // is not a place a spool can be.
  const byId = new Map(inv.printers.map((p) => [p.id, p]));
  const taken = new Set<string>();
  for (const spool of inv.spools) {
    const loc = spool.location;
    if (loc.kind === 'storage') continue;

    const printer = byId.get(loc.printer);
    if (!printer) {
      spool.location = { kind: 'storage' };
      continue;
    }
    if (loc.kind === 'ams' && (printer.amsUnits === 0 || loc.slot < 1 || loc.slot > totalSlots(printer))) {
      spool.location = { kind: 'storage' };
      continue;
    }
    if (loc.kind === 'direct' && printer.amsUnits > 0) {
      spool.location = { kind: 'storage' };
      continue;
    }

    const key = loc.kind === 'ams' ? `${loc.printer}:${loc.slot}` : loc.printer;
    if (taken.has(key)) spool.location = { kind: 'storage' };
    else taken.add(key);
  }

  for (const spool of inv.spools) {
    if (spool.inBag && !canBag(spool)) delete spool.inBag;
    else if (spool.inBag === false) delete spool.inBag;
  }
  inv.resealBags = Math.max(bagsInUse(inv), Math.round(inv.resealBags ?? 0));
}
