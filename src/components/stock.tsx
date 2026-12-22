import type { JSX } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { isEmpty, needsSpool, type Spool, wholePct } from '../lib/types';
import { matchesGroup, type ColourGroup, type ProductLine } from '../lib/stock';
import { finishName } from '../lib/catalog';
import { Icon } from './ui';

/** Shared by Inventory and Load: the same colour list, the same way to find your way through it. */

function levelColour(pct: number): string {
  return pct <= 15 ? 'var(--red)' : pct <= 30 ? 'var(--accent)' : 'var(--green)';
}

const MAX_BARS = 5;

/** Emptiest on the left, filling up to the right; a sealed spool is full, so it comes last. */
function byLevel(a: Spool, b: Spool): number {
  return (a.sealed ? 101 : a.remainingPct) - (b.sealed ? 101 : b.remainingPct);
}

export function Reels({ spools }: { spools: Spool[] }): JSX.Element {
  const shown = [...spools].sort(byLevel).slice(0, MAX_BARS);
  return (
    <span class="reels" aria-hidden="true">
      {shown.map((s) =>
        s.sealed ? (
          // A refill with no spool yet is a loose coil: smaller, centred.
          <span key={s.id} class={needsSpool(s) ? 'reel reel--sealed reel--refill' : 'reel reel--sealed'} />
        ) : (
          <span key={s.id} class={['reel', isEmpty(s) && 'reel--empty', s.inBag && 'reel--bagged', s.form === 'refill' && s.mounted && 'reel--reusable'].filter(Boolean).join(' ')}>
            <span style={{ height: `${Math.max(s.remainingPct, 4)}%`, background: levelColour(wholePct(s.remainingPct)) }} />
          </span>
        ),
      )}
      {spools.length > MAX_BARS && <span class="reels__more">+{spools.length - MAX_BARS}</span>}
    </span>
  );
}

export function SearchField({
  value,
  onInput,
  label = 'Search filament',
  placeholder = 'Search colour, brand, material',
}: {
  value: string;
  onInput: (q: string) => void;
  label?: string;
  placeholder?: string;
}): JSX.Element {
  return (
    <div class="searchfield">
      <Icon name="search" size={16} />
      <label class="sr-only" for="q">
        {label}
      </label>
      <input
        id="q"
        type="search"
        value={value}
        onInput={(e) => onInput((e.target as HTMLInputElement).value)}
        placeholder={placeholder}
      />
    </div>
  );
}

/**
 * The filter above a stock list, shared by Inventory and Load: search, a tile
 * per material family, then a tile per product line in the chosen family.
 * Tiles filter the list rather than scroll it, so a short list stays short.
 */
export function useLineFilter(all: ProductLine[]): { visible: ProductLine[]; filter: JSX.Element } {
  const [query, setQuery] = useState('');
  const [fam, setFam] = useState('');
  const [line, setLine] = useState('');

  const fams = useMemo(() => {
    const counts = new Map<string, number>();
    for (const l of all) counts.set(l.family, (counts.get(l.family) ?? 0) + l.spools);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [all]);
  const total = all.reduce((n, l) => n + l.spools, 0);
  // A filter left over from spools that are gone falls back to everything.
  const activeFam = fams.some(([f]) => f === fam) ? fam : '';
  const famLines = activeFam ? all.filter((l) => l.family === activeFam) : [];
  const activeLine = famLines.some((l) => l.key === line) ? line : '';

  const visible = useMemo(
    () =>
      all
        .filter((l) => (!activeFam || l.family === activeFam) && (!activeLine || l.key === activeLine))
        .map((l) => (query.trim() ? { ...l, groups: l.groups.filter((g) => matchesGroup(g, query)) } : l))
        .filter((l) => l.groups.length > 0),
    [all, activeFam, activeLine, query],
  );

  const filter = (
    <div class="invfilter">
      <SearchField value={query} onInput={setQuery} placeholder="Search colour, brand, type" />
      <div class="famgrid" style={{ '--cols': Math.min(fams.length + 1, 5) }} role="group" aria-label="Filter by material">
        <FamTile name="All" count={total} on={!activeFam} onClick={() => setFam('')} />
        {fams.map(([f, n]) => (
          <FamTile
            key={f}
            name={f}
            count={n}
            on={activeFam === f}
            onClick={() => {
              setFam(f);
              setLine('');
            }}
          />
        ))}
      </div>
      {famLines.length > 1 && (
        <div class="linegrid" role="group" aria-label={`Filter ${activeFam} by type`}>
          {famLines.map((l) => (
            <button key={l.key} type="button" class="linetile" aria-pressed={activeLine === l.key} onClick={() => setLine(activeLine === l.key ? '' : l.key)}>
              <span class="grow">
                <span class="linetile__name">{finishName(l.material, l.family)}</span>
                <span class="linetile__brand">{l.brand}</span>
              </span>
              <span class="mono linetile__n">{l.spools}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );

  return { visible, filter };
}

function FamTile({ name, count, on, onClick }: { name: string; count: number; on: boolean; onClick: () => void }): JSX.Element {
  return (
    <button type="button" class="famtile" data-on={on} aria-pressed={on} onClick={onClick}>
      <span class="famtile__name">{name}</span>
      <span class="famtile__sub mono">{count}</span>
    </button>
  );
}

/** "2 sealed, 1 open at 40%": a colour's stock at a glance. */
export function groupSummary(g: ColourGroup): string {
  const open = g.spools.length - g.sealed - g.empty;
  const parts = [];
  if (g.sealed) parts.push(`${g.sealed} sealed`);
  if (open === 1) parts.push(`1 open at ${g.openPct}%`);
  else if (open > 1) parts.push(`${open} open`);
  if (g.empty) parts.push(`${g.empty} empty`);
  return parts.join(', ');
}
