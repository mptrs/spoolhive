import type { JSX } from 'preact';
import { useMemo } from 'preact/hooks';
import { canEdit, useApp } from '../lib/store';
import { href, navigate } from '../lib/router';
import { colourGroups, productLines, type ColourGroup, type ProductLine } from '../lib/stock';
import { Reels, groupSummary, useLineFilter } from '../components/stock';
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
  const lowCount = useMemo(() => colourGroups(inv.spools).filter((g) => g.low).length, [inv.spools]);

  const all = useMemo(() => productLines(inv.spools), [inv.spools]);
  const { visible, filter } = useLineFilter(all);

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
        {inv.spools.length > 0 && filter}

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

function lineSummary(l: ProductLine): string {
  const empty = l.groups.reduce((n, g) => n + g.empty, 0);
  const open = l.spools - l.sealed - empty;
  return [`${l.spools} ${l.spools === 1 ? 'spool' : 'spools'}`, l.sealed ? `${l.sealed} sealed` : '', open ? `${open} open` : '', empty ? `${empty} empty` : '']
    .filter(Boolean)
    .join(' · ');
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
      aria-label={`${g.colorName}, ${g.brand} ${g.material}: ${count}${groupSummary(g)}${g.loaded ? ', in a printer' : ''}`}
    >
      <SpoolDisc hex={g.hex} hexes={g.hexes} pct={first.remainingPct} reusable={first.form === 'refill' && first.mounted} size={30} />
      <span class="grow">
        <span class="colourrow__name truncate" data-low={g.low}>
          {g.colorName}
          {g.low && <span class="sr-only"> (running low)</span>}
        </span>
        <span class="colourrow__sub truncate">{groupSummary(g)}</span>
      </span>
      <span class="colourrow__printer">{g.loaded && <Icon name="loaded" size={18} />}</span>
      <Reels spools={g.spools} />
    </a>
  );
}
