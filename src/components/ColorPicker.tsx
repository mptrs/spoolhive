import type { JSX } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { brands, colorsFor, finishName, matchesType, materialsFor, typeKey, types, type CatalogType } from '../lib/catalog';
import { family } from '../lib/stock';
import { useApp } from '../lib/store';
import { BackButton, Icon, Swatch, TabBar, swatchBackground } from './ui';
import { SearchField } from './stock';

export interface Picked {
  brand: string;
  material: string;
  color: string;
  hex: string;
  hexes?: string[];
}

type View = 'find' | 'browse' | 'custom';

const HEX = /^#[0-9a-f]{6}$/i;

const MAX_MATCHES = 8;
const MAX_POPULAR = 6;
/** Your own types shown before "Show all": enough for the usual restock, short enough to reach Browse. */
const MAX_OWNED = 6;

function findType(brand?: string, material?: string): CatalogType | null {
  if (!brand || !material) return null;
  return types.find((t) => t.brand === brand && t.material === material) ?? null;
}

/**
 * The catalogue browser, shared by adding a spool and correcting the colour of
 * one you already have. Picking the type comes first: the types you already own
 * are one tap away, anything else is a few typed letters, and browsing by
 * family is the fallback.
 */
export function ColorPicker({
  title,
  meta,
  backTo,
  onBack,
  withTabBar,
  initial,
  actionLabel,
  onPick,
}: {
  title: string;
  meta?: string;
  backTo?: string;
  onBack?: () => void;
  withTabBar?: boolean;
  initial?: { brand?: string; material?: string };
  actionLabel: (picked: Picked) => string;
  onPick: (picked: Picked) => void;
}): JSX.Element {
  const { inv } = useApp();
  const [type, setType] = useState<CatalogType | null>(() => findType(initial?.brand, initial?.material));
  const [view, setView] = useState<View>('find');
  const [query, setQuery] = useState('');
  const [allOwned, setAllOwned] = useState(false);
  const [picked, setPicked] = useState<Picked | null>(null);

  const [custom, setCustom] = useState({ brand: '', material: '', name: '', hex: '#888888' });

  const owned = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of inv.spools) {
      const key = typeKey(s.brand, s.material);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [inv.spools]);
  const ownedOf = (t: CatalogType): number => owned.get(typeKey(t.brand, t.material)) ?? 0;

  const choose = (t: CatalogType): void => {
    setType(t);
    setPicked(null);
    window.scrollTo(0, 0);
  };

  const selection: Picked | null =
    view === 'custom'
      ? custom.name.trim() && HEX.test(custom.hex.trim())
        ? { brand: custom.brand.trim() || 'Other', material: custom.material.trim() || 'PLA', color: custom.name.trim(), hex: custom.hex.trim() }
        : null
      : type
        ? picked
        : null;

  let body: JSX.Element;
  if (view === 'custom') {
    body = <CustomForm value={custom} onChange={setCustom} onCancel={() => setView('find')} />;
  } else if (type) {
    const colors = colorsFor(type.brand, type.material);
    body = (
      <>
        <div class="card row" style={{ gap: '12px' }}>
          <Dots type={type} />
          <span class="grow">
            <span class="listrow__name truncate" style={{ display: 'block' }}>
              {type.material}
            </span>
            <span class="listrow__sub truncate" style={{ display: 'block' }}>
              {type.brand}
            </span>
          </span>
          <button
            type="button"
            class="btn btn--ghost btn--sm"
            onClick={() => {
              setType(null);
              setPicked(null);
            }}
          >
            Change
          </button>
        </div>
        <div class="sectionhead">
          <span class="label grow">Catalogue colour</span>
          <span class="muted">{colors.length} in this range</span>
        </div>
        <div class="grid-colors">
          {colors.map((c) => (
            <button
              key={`${c.color}-${c.hex}`}
              type="button"
              class="colortile"
              data-on={picked?.color === c.color && picked?.hex === c.hex}
              aria-label={c.color}
              onClick={() => setPicked({ brand: c.brand, material: c.material, color: c.color, hex: c.hex, hexes: c.hexes })}
            >
              <span class="colortile__swatch" style={{ background: swatchBackground(c.hex, c.hexes) }} />
              <span class="colortile__name">{c.color}</span>
            </button>
          ))}
        </div>
      </>
    );
  } else if (view === 'browse') {
    body = <Browse initialBrand={initial?.brand} onChoose={choose} onSearch={() => setView('find')} />;
  } else {
    const q = query.trim();
    const mine = types.filter((t) => ownedOf(t) > 0).sort((a, b) => ownedOf(b) - ownedOf(a) || b.count - a.count);
    const list = q
      ? types
          .filter((t) => matchesType(t, q))
          .sort((a, b) => ownedOf(b) - ownedOf(a) || b.count - a.count)
          .slice(0, MAX_MATCHES)
      : mine.length > 0
        ? allOwned
          ? mine
          : mine.slice(0, MAX_OWNED)
        : types.slice(0, MAX_POPULAR);
    const hidden = q ? 0 : mine.length - list.length;
    const heading = q ? 'Matches' : mine.length > 0 ? 'Types you own' : 'Most colours';
    body = (
      <>
        <SearchField value={query} onInput={setQuery} label="Search filament type" placeholder="Type, e.g. petg mat, elegoo silk" />
        <div class="sectionhead">
          <span class="label grow">{heading}</span>
          {q && <span class="muted">{list.length === MAX_MATCHES ? `first ${MAX_MATCHES}` : `${list.length} found`}</span>}
        </div>
        {list.length > 0 ? (
          <div class="stack" style={{ gap: '6px' }}>
            {list.map((t) => (
              <TypeRow key={typeKey(t.brand, t.material)} type={t} owned={ownedOf(t)} onClick={() => choose(t)} />
            ))}
          </div>
        ) : (
          <div class="muted" style={{ fontSize: '13px' }}>
            No type matches “{q}”. Try fewer letters, or add it as your own.
          </div>
        )}
        {hidden > 0 && (
          <button type="button" class="btn btn--ghost btn--block" style={{ marginTop: '8px' }} onClick={() => setAllOwned(true)}>
            Show all {mine.length} of your types
          </button>
        )}
        <button type="button" class="btn btn--ghost btn--block" style={{ marginTop: '14px' }} onClick={() => setView('browse')}>
          Browse all types
        </button>
        <button type="button" class="btn btn--ghost btn--block" style={{ marginTop: '8px' }} onClick={() => setView('custom')}>
          Not in the catalogue
        </button>
      </>
    );
  }

  const showAction = view === 'custom' || type !== null;

  return (
    <div class={withTabBar ? 'screen screen--tabbed' : 'screen'}>
      <header class="topbar">
        {(backTo || onBack) && <BackButton to={backTo} onBack={onBack} label="Back" />}
        <div class="topbar__title">{title}</div>
        {meta && <span class="muted">{meta}</span>}
      </header>

      <div class="screen__body">
        {body}

        {selection && (
          <div class="card row" style={{ marginTop: '18px', gap: '11px' }}>
            <Swatch hex={selection.hex} hexes={selection.hexes} size={38} />
            <span class="grow">
              <span class="listrow__name truncate" style={{ display: 'block' }}>
                {selection.color}
              </span>
              <span class="listrow__sub truncate" style={{ display: 'block' }}>
                {selection.brand} · {selection.material}
              </span>
            </span>
            <span class="mono" style={{ fontSize: '11px', color: 'var(--dim)' }}>
              {selection.hex.toUpperCase()}
            </span>
          </div>
        )}

        {showAction && (
          <button type="button" class="btn btn--block" style={{ marginTop: '14px' }} disabled={!selection} onClick={() => selection && onPick(selection)}>
            {selection ? actionLabel(selection) : view === 'custom' ? (custom.name.trim() ? 'Enter a colour like #1A2B3C' : 'Give the colour a name') : 'Pick a colour'}
          </button>
        )}
      </div>

      {withTabBar && <TabBar active="add" />}
    </div>
  );
}

/** A few of the type's colours, overlapping, so a type is recognisable at a glance. */
function Dots({ type }: { type: CatalogType }): JSX.Element {
  return (
    <span class="typedots" aria-hidden="true">
      {type.preview.map((c) => (
        <span key={`${c.color}-${c.hex}`} style={{ background: swatchBackground(c.hex, c.hexes) }} />
      ))}
    </span>
  );
}

function TypeRow({ type, owned, onClick }: { type: CatalogType; owned: number; onClick: () => void }): JSX.Element {
  return (
    <button type="button" class="typerow" onClick={onClick}>
      <Dots type={type} />
      <span class="grow">
        <span class="listrow__name truncate" style={{ display: 'block' }}>
          {type.material}
        </span>
        <span class="listrow__sub truncate" style={{ display: 'block' }}>
          {type.brand} · {type.count} {type.count === 1 ? 'colour' : 'colours'}
        </span>
      </span>
      {owned > 0 && <span class="pill pill--ok">{owned} owned</span>}
      <Icon name="chevronRight" size={16} />
    </button>
  );
}

/** Brand, then the base material (PLA, PETG, …), then its finish: every option on screen, nothing to scroll sideways. */
function Browse({
  initialBrand,
  onChoose,
  onSearch,
}: {
  initialBrand?: string;
  onChoose: (t: CatalogType) => void;
  onSearch: () => void;
}): JSX.Element {
  const [brand, setBrand] = useState(initialBrand && brands.includes(initialBrand) ? initialBrand : (brands[0] ?? ''));
  const groups = useMemo(() => {
    const byFamily = new Map<string, CatalogType[]>();
    for (const m of materialsFor(brand)) {
      const t = findType(brand, m);
      if (!t) continue;
      const f = family(m);
      byFamily.set(f, [...(byFamily.get(f) ?? []), t]);
    }
    const total = (ts: CatalogType[]): number => ts.reduce((n, t) => n + t.count, 0);
    return [...byFamily.entries()].map(([name, ts]) => ({ name, types: ts, colours: total(ts) })).sort((a, b) => b.colours - a.colours);
  }, [brand]);

  const [fam, setFam] = useState<string>('');
  const active = groups.find((g) => g.name === fam) ?? groups[0];

  return (
    <>
      <div class="seg">
        {brands.map((b) => (
          <button key={b} type="button" data-on={brand === b} onClick={() => setBrand(b)}>
            {b}
          </button>
        ))}
      </div>

      <div class="famgrid">
        {groups.map((g) => (
          <button
            key={g.name}
            type="button"
            class="famtile"
            data-on={active?.name === g.name}
            onClick={() => (g.types.length === 1 ? onChoose(g.types[0]) : setFam(g.name))}
          >
            <span class="famtile__name">{g.name}</span>
            <span class="famtile__sub">{g.types.length > 1 ? `${g.types.length} finishes` : `${g.colours} colours`}</span>
          </button>
        ))}
      </div>

      {active && active.types.length > 1 && (
        <>
          <div class="sectionhead">
            <span class="label grow">{active.name} finish</span>
            <span class="muted">most colours first</span>
          </div>
          <div class="fingrid">
            {active.types.map((t) => (
              <button key={t.material} type="button" class="fintile" onClick={() => onChoose(t)}>
                <span class="grow">{finishName(t.material, active.name)}</span>
                <span class="mono fintile__n">{t.count}</span>
              </button>
            ))}
          </div>
        </>
      )}

      <button type="button" class="btn btn--ghost btn--block" style={{ marginTop: '18px' }} onClick={onSearch}>
        Search instead
      </button>
    </>
  );
}

interface CustomValue {
  brand: string;
  material: string;
  name: string;
  hex: string;
}

function CustomForm({ value, onChange, onCancel }: { value: CustomValue; onChange: (v: CustomValue) => void; onCancel: () => void }): JSX.Element {
  const set = (patch: Partial<CustomValue>): void => onChange({ ...value, ...patch });
  return (
    <>
      <button type="button" class="btn btn--ghost btn--sm" onClick={onCancel}>
        Back to the catalogue
      </button>

      <div class="row" style={{ gap: '10px', marginTop: '18px', alignItems: 'flex-start' }}>
        <div class="grow">
          <label class="label" for="cb" style={{ marginBottom: '8px' }}>
            Brand
          </label>
          <input id="cb" class="field" value={value.brand} placeholder="Sunlu, Polymaker, …" onInput={(e) => set({ brand: (e.target as HTMLInputElement).value })} />
        </div>
        <div class="grow">
          <label class="label" for="cm" style={{ marginBottom: '8px' }}>
            Material
          </label>
          <input id="cm" class="field" value={value.material} placeholder="PLA" onInput={(e) => set({ material: (e.target as HTMLInputElement).value })} />
        </div>
      </div>

      <label class="label" for="cn" style={{ margin: '14px 0 8px' }}>
        Colour name
      </label>
      <input id="cn" class="field" value={value.name} placeholder="Forest Green" onInput={(e) => set({ name: (e.target as HTMLInputElement).value })} />

      <label class="label" for="ch" style={{ margin: '14px 0 8px' }}>
        Colour
      </label>
      <div class="row" style={{ gap: '10px' }}>
        <input
          id="ch"
          type="color"
          value={value.hex}
          onInput={(e) => set({ hex: (e.target as HTMLInputElement).value })}
          style={{ width: '56px', height: '46px', background: 'none', border: '1px solid var(--line)', borderRadius: '11px', padding: '4px' }}
        />
        <input class="field grow mono" value={value.hex} aria-label="Colour hex, such as #1A2B3C" aria-invalid={!HEX.test(value.hex.trim())} onInput={(e) => set({ hex: (e.target as HTMLInputElement).value })} />
      </div>
    </>
  );
}
