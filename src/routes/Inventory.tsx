import type { JSX } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { canEdit, useApp } from '../lib/store';
import { href, navigate } from '../lib/router';
import { colourGroups, matchesGroup, productLines, type ColourGroup, type ProductLine } from '../lib/stock';
import { finishName } from '../lib/catalog';
import { Reels, SearchField } from '../components/stock';
import { isEmpty, needsSpool } from '../lib/types';
import { Icon, SpoolDisc, TabBar } from '../components/ui';
import { SpoolDetail } from './SpoolDetail';
import { useHeaderHeight, useWide } from '../lib/viewport';

export function Inventory({ selected }: { selected: string | null }): JSX.Element {
  const app = useApp();
  const wide = useWide();
  const header = useHeaderHeight<HTMLElement>();
  const { inv } = app;
  const writable = canEdit(app);
  const [query, setQuery] = useState('');
  const [fam, setFam] = useState('');
  const [line, setLine] = useState('');

  const all = useMemo(() => productLines(inv.spools), [inv.spools]);
  const lowCount = useMemo(() => colourGroups(inv.spools).filter((g) => g.low).length, [inv.spools]);

  const fams = useMemo(() => {
    const counts = new Map<string, number>();
    for (const l of all) counts.set(l.family, (counts.get(l.family) ?? 0) + l.spools);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [all]);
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

  const sealed = inv.spools.filter((s) => s.sealed).length;
  const empty = inv.spools.filter(isEmpty).length;
  const grams = inv.spools.reduce((sum, s) => sum + (s.netWeightG * s.remainingPct) / 100, 0);

  const list = (
    <div class="screen screen--tabbed screen--wide">
      <header ref={header} class="topbar" style={{ display: 'block', borderBottom: '1px solid var(--line-soft)' }}>
        <h1 style={{ margin: 0 }}>Inventory</h1>
        <div class="mono" style={{ fontSize: '11.5px', color: 'var(--faint)', marginTop: '3px' }}>
          {inv.spools.length} spools · {sealed} sealed · {inv.spools.length - sealed - empty} open{empty ? ` · ${empty} empty` : ''} · ≈ {(grams / 1000).toFixed(1)} kg
        </div>

        {lowCount > 0 && (
          <a class="reorderbar" href={href('/reorder')} style={{ marginTop: '12px' }}>
            <Icon name="warn" size={16} />
            <span class="grow">
              <b style={{ fontWeight: 600 }}>
                {lowCount} {lowCount === 1 ? 'colour' : 'colours'}
              </b>{' '}
              running low
            </span>
            <span>Reorder ›</span>
          </a>
        )}
      </header>

      <div class="screen__body">
        {inv.spools.length > 0 && (
          <div class="invfilter">
            <SearchField value={query} onInput={setQuery} placeholder="Search colour, brand, type" />
            <div class="famgrid" style={{ '--cols': Math.min(fams.length + 1, 5) }} role="group" aria-label="Filter by material">
              <FamTile name="All" count={inv.spools.length} on={!activeFam} onClick={() => setFam('')} />
              {fams.map(([f, n]) => (
                <FamTile key={f} name={f} count={n} on={activeFam === f} onClick={() => { setFam(f); setLine(''); }} />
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
        )}

        {visible.length === 0 && (
          <div class="empty">
            {inv.spools.length === 0 ? (
              <>
                Nothing logged yet.
                {writable && (
                  <>
                    <br />
                    <a href={href('/add')}>Add your first spool</a>
                  </>
                )}
              </>
            ) : (
              'No spools match that.'
            )}
          </div>
        )}

        {visible.map((l) => (
          <section key={l.key}>
            <div class="famhead famhead--line">
              <h2>
                {l.material} <span>{l.brand}</span>
              </h2>
              <div class="famhead__sub">{lineSummary(l)}</div>
            </div>
            <div class="groups">
              {l.groups.map((g) => (
                <GroupRow key={g.key} group={g} selected={selected} />
              ))}
            </div>
          </section>
        ))}

        {visible.length > 0 && (
          <div class="legend">
            <span>
              <span class="reel reel--sealed" style={{ height: '16px' }} />
              sealed
            </span>
            <span>
              <span class="reel" style={{ height: '16px' }}>
                <span style={{ height: '60%', background: 'var(--green)' }} />
              </span>
              open
            </span>
            {inv.spools.some((s) => s.form === 'refill' && s.mounted) && (
              <span>
                <span class="reel reel--reusable" style={{ height: '16px' }}>
                  <span style={{ height: '60%', background: 'var(--green)' }} />
                </span>
                on reusable spool
              </span>
            )}
            {inv.spools.some(needsSpool) && (
              <span>
                <span class="reel reel--sealed reel--refill" />
                refill, no spool yet
              </span>
            )}
            {inv.spools.some((s) => s.inBag) && (
              <span>
                <span class="reel reel--bagged" style={{ height: '16px' }}>
                  <span style={{ height: '60%', background: 'var(--green)' }} />
                </span>
                in reseal bag
              </span>
            )}
            <span>
              <span style={{ color: 'var(--accent)', display: 'flex' }}>
                <Icon name="loaded" size={14} />
              </span>
              in a printer
            </span>
          </div>
        )}
      </div>

      <TabBar active="inventory" />
    </div>
  );

  if (!wide) return list;
  return (
    <div class="split">
      {list}
      <aside class="detailpane" aria-label="Spool">
        {selected ? (
          <SpoolDetail key={selected} id={selected} embedded />
        ) : (
          <div class="empty">Pick a spool to see its level, where it is and what has been used.</div>
        )}
      </aside>
    </div>
  );
}

/**
 * With a spool already open beside the list, picking another one swaps it in
 * place, so Back returns to where you came from instead of through every spool.
 */
function swapSpool(e: MouseEvent, selected: string | null, id: string): void {
  if (selected === null) return;
  e.preventDefault();
  if (id !== selected) navigate(`/spool/${id}`, { replace: true });
}

function FamTile({ name, count, on, onClick }: { name: string; count: number; on: boolean; onClick: () => void }): JSX.Element {
  return (
    <button type="button" class="famtile" data-on={on} aria-pressed={on} onClick={onClick}>
      <span class="famtile__name">{name}</span>
      <span class="famtile__sub mono">{count}</span>
    </button>
  );
}

function lineSummary(l: ProductLine): string {
  const empty = l.groups.reduce((n, g) => n + g.empty, 0);
  const open = l.spools - l.sealed - empty;
  return [`${l.spools} ${l.spools === 1 ? 'spool' : 'spools'}`, l.sealed ? `${l.sealed} sealed` : '', open ? `${open} open` : '', empty ? `${empty} empty` : '']
    .filter(Boolean)
    .join(' · ');
}

function summary(g: ColourGroup): string {
  const open = g.spools.length - g.sealed - g.empty;
  const parts = [];
  if (g.sealed) parts.push(`${g.sealed} sealed`);
  if (open === 1) parts.push(`1 open at ${Math.round(g.openPct)}%`);
  else if (open > 1) parts.push(`${open} open`);
  if (g.empty) parts.push(`${g.empty} empty`);
  return parts.join(', ');
}

/**
 * One card per colour. Picking it opens its first spool - the loaded one, else
 * the fullest open one - and the spool page switches between the others, so the
 * list never has to fold open.
 */
function GroupRow({ group: g, selected }: { group: ColourGroup; selected: string | null }): JSX.Element {
  const first = g.spools[0];
  const count = g.spools.length > 1 ? `${g.spools.length} spools, ` : '';
  return (
    <a
      class="colourrow"
      data-active={g.spools.some((s) => s.id === selected)}
      href={href(`/spool/${first.id}`)}
      onClick={(e) => swapSpool(e, selected, first.id)}
      aria-label={`${g.colorName}, ${g.brand} ${g.material}: ${count}${summary(g)}${g.loaded ? ', in a printer' : ''}`}
    >
      <SpoolDisc hex={g.hex} hexes={g.hexes} pct={first.remainingPct} reusable={first.form === 'refill' && first.mounted} size={30} />
      <span class="grow">
        <span class="colourrow__name truncate" data-low={g.low}>
          {g.colorName}
          {g.low && <span class="sr-only"> (running low)</span>}
        </span>
        <span class="colourrow__sub truncate">{summary(g)}</span>
      </span>
      <span class="colourrow__printer">{g.loaded && <Icon name="loaded" size={18} />}</span>
      <Reels spools={g.spools} />
    </a>
  );
}
