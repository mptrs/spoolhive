import type { JSX } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { useApp } from '../lib/store';
import { navigate, query } from '../lib/router';
import { totalSlots, type Location } from '../lib/types';
import { BackButton, Icon, Note, Swatch } from '../components/ui';
import { ColorPicker, type Picked } from '../components/ColorPicker';
import { addSpools, decodeLocation, encodeLocation, locationOptions } from '../lib/actions';

/** Enough for a bulk order; more than this is a mis-tap. */
const MAX_COUNT = 20;

/** "one goes" / "3 go": the rest after the first of `count`. */
function others(count: number, one = 'goes', many = 'go'): string {
  return count === 2 ? `one ${one}` : `${count - 1} ${many}`;
}

export function AddSpool(): JSX.Element {
  const { inv } = useApp();
  const params = query();

  const initialLocation: Location = useMemo(() => {
    const printer = params.get('printer');
    const slot = params.get('slot');
    if (!printer) return { kind: 'storage' };
    const target = inv.printers.find((p) => p.id === printer);
    if (!target) return { kind: 'storage' };
    if (target.amsUnits === 0) return { kind: 'direct', printer };
    const n = Number(slot ?? 1);
    return Number.isInteger(n) && n >= 1 && n <= totalSlots(target) ? { kind: 'ams', printer, slot: n } : { kind: 'storage' };
    // The query string is read once, when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [selection, setSelection] = useState<Picked | null>(null);

  const [location, setLoc] = useState<Location>(initialLocation);
  const [form, setForm] = useState<'spool' | 'refill'>('spool');
  const [mounted, setMounted] = useState(false);
  const [sealed, setSealed] = useState(true);
  const [remaining, setRemaining] = useState(100);
  const [weight, setWeight] = useState(1000);
  const [count, setCount] = useState(1);
  // A refill with no spool under it is still in its factory bag.
  const isSealed = sealed || (form === 'refill' && !mounted);

  if (!selection) {
    return (
      <ColorPicker
        title="Add spool"
        meta="1 of 2"
        withTabBar
        actionLabel={(s) => `Next: ${s.color}`}
        onPick={setSelection}
      />
    );
  }

  return (
      <div class="screen">
        <header class="topbar">
          <BackButton label="Back to colour" onBack={() => setSelection(null)} />
          <div class="topbar__title">Spool details</div>
          <span class="muted">2 of 2</span>
        </header>

        <div class="screen__body">
          <div class="card row">
            <Swatch hex={selection.hex} hexes={selection.hexes} size={44} />
            <div class="grow">
              <div style={{ fontSize: '14px', fontWeight: 600 }}>{selection.color}</div>
              <div class="muted" style={{ marginTop: '2px' }}>
                {selection.brand} · {selection.material}
              </div>
            </div>
            <span class="mono" style={{ fontSize: '11px', color: 'var(--dim)' }}>
              {selection.hex.toUpperCase()}
            </span>
          </div>

          <div class="card row qtycard" data-many={count > 1} style={{ marginTop: '12px' }}>
            <span class="grow">
              <span style={{ display: 'block', fontSize: '13.5px', fontWeight: 600 }}>How many</span>
              <span class="muted" style={{ display: 'block', marginTop: '2px' }}>
                {count === 1 ? 'Same colour, bought together' : `${count} identical spools in one go`}
              </span>
            </span>
            <div class="stepper stepper--lg">
              <button type="button" aria-label="One fewer" disabled={count <= 1} onClick={() => setCount(Math.max(1, count - 1))}>
                <Icon name="minus" size={18} />
              </button>
              <span aria-live="polite">{count}</span>
              <button type="button" aria-label="One more" disabled={count >= MAX_COUNT} onClick={() => setCount(Math.min(MAX_COUNT, count + 1))}>
                <Icon name="plus" size={18} />
              </button>
            </div>
          </div>

          <div style={{ marginTop: '16px' }}>
            <span class="label" style={{ marginBottom: '8px' }}>
              What arrived
            </span>
            <div class="seg">
              <button type="button" data-on={form === 'spool'} onClick={() => { setForm('spool'); setMounted(false); }}>
                On a spool
              </button>
              <button type="button" data-on={form === 'refill'} onClick={() => setForm('refill')}>
                Refill
              </button>
            </div>
          </div>

          {form === 'refill' && (
            <div style={{ marginTop: '12px' }}>
              <label class="row card" style={{ gap: '12px' }}>
                <span class="grow">
                  <span style={{ display: 'block', fontSize: '13.5px', fontWeight: 600 }}>Already on a reusable spool</span>
                  <span class="muted" style={{ display: 'block', marginTop: '3px' }}>
                    {inv.emptySpools} empty {inv.emptySpools === 1 ? 'spool' : 'spools'} free
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={mounted}
                  disabled={inv.emptySpools === 0}
                  onChange={(e) => setMounted((e.target as HTMLInputElement).checked)}
                  style={{ width: '22px', height: '22px', accentColor: 'var(--accent)' }}
                />
              </label>
            </div>
          )}

          {!(form === 'refill' && !mounted) && (
            <div style={{ marginTop: '14px' }}>
              <span class="label" style={{ marginBottom: '8px' }}>
                Packaging
              </span>
              <div class="seg">
                <button type="button" data-on={sealed} onClick={() => { setSealed(true); setRemaining(100); }}>
                  Sealed
                </button>
                <button type="button" data-on={!sealed} onClick={() => setSealed(false)}>
                  Already opened
                </button>
              </div>
            </div>
          )}

          {!isSealed && (
            <div style={{ marginTop: '14px' }}>
              <div class="row" style={{ alignItems: 'baseline' }}>
                <label class="label grow" for="rem2">
                  Roughly how full
                </label>
                <span class="mono" style={{ fontSize: '15px' }}>
                  {remaining}%
                </span>
              </div>
              <input
                id="rem2"
                class="range"
                type="range"
                min={0}
                max={100}
                step={5}
                value={remaining}
                style={{ marginTop: '14px', '--track': `linear-gradient(90deg, #4fb477 0 ${remaining}%, #0c0d10 ${remaining}% 100%)` }}
                onInput={(e) => setRemaining(Number((e.target as HTMLInputElement).value))}
              />
            </div>
          )}

          <div class="row" style={{ marginTop: '14px', gap: '10px', alignItems: 'flex-start' }}>
            <div class="grow">
              <label class="label" for="addloc" style={{ marginBottom: '8px' }}>
                Where is it
              </label>
              <select id="addloc" class="field" value={encodeLocation(location)} onChange={(e) => setLoc(decodeLocation((e.target as HTMLSelectElement).value))}>
                {locationOptions(inv.printers).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <div class="grow">
              <label class="label" for="weight" style={{ marginBottom: '8px' }}>
                Net weight
              </label>
              <select id="weight" class="field" value={String(weight)} onChange={(e) => setWeight(Number((e.target as HTMLSelectElement).value))}>
                <option value="1000">1 kg</option>
                <option value="750">750 g</option>
                <option value="500">500 g</option>
                <option value="250">250 g</option>
              </select>
            </div>
          </div>

          <button
            type="button"
            class="btn btn--block"
            style={{ marginTop: '20px' }}
            onClick={() => {
              const [id] = addSpools({
                brand: selection.brand,
                material: selection.material,
                colorName: selection.color,
                hex: selection.hex,
                hexes: selection.hexes,
                form,
                mounted: form === 'refill' ? mounted : false,
                netWeightG: weight,
                remainingPct: isSealed ? 100 : remaining,
                sealed: isSealed,
                openedAt: isSealed ? undefined : new Date().toISOString(),
                dryState: 'dry',
                location: form === 'refill' && !mounted ? { kind: 'storage' } : location,
              }, count);
              navigate(`/spool/${id}`, { replace: true });
            }}
          >
            {count === 1 ? 'Add to inventory' : `Add ${count} spools to inventory`}
          </button>

          {count > 1 && location.kind !== 'storage' && !(form === 'refill' && !mounted) && (
            <div style={{ marginTop: '12px' }}>
              <Note>
                One goes {location.kind === 'ams' ? `into AMS slot ${location.slot}` : 'into the printer'}. The other {others(count)} to storage.
              </Note>
            </div>
          )}

          {count > 1 && !isSealed && (
            <div style={{ marginTop: '12px' }}>
              <Note>Only the first is marked opened. The other {others(count, 'stays', 'stay')} sealed.</Note>
            </div>
          )}

          {count > 1 && form === 'refill' && mounted && (
            <div style={{ marginTop: '12px' }}>
              <Note>Only the first goes on a reusable spool. The other {others(count, 'waits', 'wait')} in storage as refills.</Note>
            </div>
          )}

          {form === 'refill' && !mounted && (
            <div style={{ marginTop: '12px' }}>
              <Note>A refill with no spool under it stays sealed in storage until you mount it.</Note>
            </div>
          )}
        </div>
      </div>
    );
}
