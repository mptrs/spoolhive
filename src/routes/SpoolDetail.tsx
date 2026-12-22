import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { canEdit, useApp } from '../lib/store';
import { href, navigate } from '../lib/router';
import { colourGroups, groupKey } from '../lib/stock';
import { bagsInUse, canBag, freeBags, isEmpty, isLoaded, locationText, needsSpool, remainingGrams, wholePct } from '../lib/types';
import { Icon, Note, SpoolDisc } from '../components/ui';
import { deleteSpool, markEmpty, mountRefill, recordPrint, returnEmptySpool, setInBag, setSealed, unloadSpool } from '../lib/actions';
import { shortDate } from '../lib/util';
import { entryTime, lastPrint } from '../lib/history';
import { SpoolHistory } from '../components/SpoolHistory';
import { Sheet, SheetHead } from '../components/Sheet';

function levelColour(pct: number): string {
  return pct <= 15 ? 'var(--red)' : pct <= 30 ? 'var(--accent)' : 'var(--green)';
}

/** One spool, in a window over whichever screen it was picked from. */
export function SpoolSheet({ id, onClose }: { id: string; onClose: () => void }): JSX.Element {
  // Going back takes a moment; a second tap in that time must not go back twice.
  const closing = useRef<string | null>(null);
  const close = (): void => {
    if (closing.current === id) return;
    closing.current = id;
    onClose();
  };
  return (
    <Sheet labelledby="spool-title" onClose={close}>
      <SpoolDetail key={id} id={id} onClose={close} />
    </Sheet>
  );
}

function SpoolDetail({ id, onClose }: { id: string; onClose: () => void }): JSX.Element {
  const app = useApp();
  const { inv } = app;
  const writable = canEdit(app);
  const spool = inv.spools.find((s) => s.id === id);
  const [grams, setGrams] = useState('');
  const view = useRef<HTMLDivElement>(null);
  const historyLink = useRef<HTMLButtonElement>(null);
  // While history has taken the spool's place: how tall the spool was.
  const [historyHeight, setHistoryHeight] = useState<number | null>(null);
  const cameBack = useRef(false);
  useEffect(() => {
    if (historyHeight === null && cameBack.current) historyLink.current?.focus();
    cameBack.current = historyHeight !== null;
  }, [historyHeight]);
  // A regular spool that just ran out: only the user knows whether its spool is reusable.
  const [askReusable, setAskReusable] = useState(false);

  if (!spool) {
    return (
      <>
        <SheetHead closeLabel="Close spool" onClose={onClose}>
          <h2 id="spool-title" class="grow">
            Spool
          </h2>
        </SheetHead>
        <div class="empty">That spool is no longer in the inventory.</div>
      </>
    );
  }

  if (historyHeight !== null) {
    return (
      <SpoolHistory
        inv={inv}
        spool={spool}
        writable={writable}
        minHeight={historyHeight}
        onBack={() => setHistoryHeight(null)}
        onClose={onClose}
      />
    );
  }

  const pct = wholePct(spool.remainingPct);
  const siblings = colourGroups(inv.spools).find((g) => g.key === groupKey(spool))?.spools ?? [spool];
  const used = Number(grams);
  const canSubtract = used > 0 && Number.isFinite(used);
  const grounded = needsSpool(spool);
  const printed = lastPrint(spool);
  // A refill always sits on a reusable spool, which goes back to the pool by itself.
  // A print can run a spool down while it stays loaded; it is only used up once it comes out.
  const asksOnEmpty = spool.form === 'spool' && (pct > 0 || isLoaded(spool));
  const empty = isEmpty(spool);

  const submit = (e: Event): void => {
    e.preventDefault();
    if (!canSubtract) return;
    recordPrint(spool.id, used);
    setGrams('');
  };

  return (
    <div ref={view}>
      <SheetHead closeLabel="Close spool" onClose={onClose}>
        <SpoolDisc hex={spool.hex} hexes={spool.hexes} pct={pct} reusable={spool.form === 'refill' && spool.mounted} size={48} />
        <div class="grow">
          <h2 id="spool-title" class="spooltitle">
            {spool.colorName}
          </h2>
          <div style={{ fontSize: '13px', color: 'var(--dim)', marginTop: '2px' }}>
            {spool.brand} · {spool.material}
          </div>
        </div>
      </SheetHead>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
        {/* Every spool of this colour, in the order the inventory picks the first one. */}
        {siblings.length > 1 && (
          <nav class="spoolchips" aria-label={`${siblings.length} spools of ${spool.colorName}`}>
            {siblings.map((s) => (
              <a
                key={s.id}
                class="spoolchip"
                data-active={s.id === spool.id}
                aria-current={s.id === spool.id ? 'page' : undefined}
                href={href(`/spool/${s.id}`)}
                title={locationText(inv, s.location)}
                onClick={(e) => {
                  // Switching between spools of one colour is one step, not a trail to walk back through.
                  e.preventDefault();
                  if (s.id !== spool.id) navigate(`/spool/${s.id}`, { replace: true });
                }}
              >
                <SpoolDisc hex={s.hex} hexes={s.hexes} pct={s.remainingPct} reusable={s.form === 'refill' && s.mounted} size={18} />
                {s.sealed ? 'sealed' : isEmpty(s) ? 'empty' : `${wholePct(s.remainingPct)}%`}
                {isLoaded(s) && <Icon name="loaded" size={13} />}
              </a>
            ))}
          </nav>
        )}

        <div class="stack" style={{ gap: '10px' }}>
          <div class="row" style={{ alignItems: 'baseline' }}>
            <span class="mono" style={{ fontSize: '34px', fontWeight: 500, color: spool.sealed ? 'var(--green-text)' : levelColour(pct) }}>
              {pct}%
            </span>
            <span style={{ fontSize: '14px', color: 'var(--dim)' }}>
              {spool.sealed ? 'sealed, full' : empty ? (isLoaded(spool) ? 'empty, still loaded' : 'empty') : `≈ ${remainingGrams(spool)} g left`}
            </span>
          </div>
          <div style={{ height: '8px', borderRadius: '4px', background: 'var(--surface-3)', overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${pct}%`, background: spool.sealed ? 'var(--green)' : levelColour(pct) }} />
          </div>
        </div>

        {writable && (
          <form class="stack" style={{ gap: '8px' }} onSubmit={submit}>
            <label class="label" for="used">
              Print done
            </label>
            <div class="printdone">
              <div class="printdone__field">
                <input
                  id="used"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  placeholder="Weight from Bambu Studio"
                  value={grams}
                  onInput={(e) => setGrams((e.target as HTMLInputElement).value)}
                />
                <span style={{ color: 'var(--faint)', fontSize: '14px' }}>g</span>
              </div>
              <button type="submit" class="printdone__go" aria-label="Subtract from spool" disabled={!canSubtract}>
                <Icon name="check" size={22} />
              </button>
            </div>
          </form>
        )}

        {/* The quick answer to "did I already log that print?", right under where you log it. */}
        {(spool.history?.length ?? 0) > 0 && (
          <div class="lastlogged">
            <span class="grow">
              {printed ? (
                <>
                  Last print: <span class="mono lastlogged__g">−{Math.round(printed.grams ?? 0)}{'\u202F'}g</span> {entryTime(printed.at).toLowerCase()}
                </>
              ) : (
                'No prints logged yet'
              )}
            </span>
            <button ref={historyLink} type="button" class="lastlogged__link" onClick={() => setHistoryHeight(view.current?.offsetHeight ?? 0)}>
              History
            </button>
          </div>
        )}

        <div class="detailrows">
          {isLoaded(spool) ? (
            <div class="detailrow">
              <span style={{ color: 'var(--accent)', display: 'flex' }}>
                <Icon name="loaded" />
              </span>
              <span class="grow">{locationText(inv, spool.location)}</span>
              {writable && (
                <button
                  type="button"
                  class="btn btn--ghost btn--row"
                  onClick={() => {
                    unloadSpool(spool.id);
                    if (empty && asksOnEmpty) setAskReusable(true);
                  }}
                >
                  Take out
                </button>
              )}
            </div>
          ) : (
            <div class="detailrow">
              <Icon name="spool" />
              <span class="grow">{locationText(inv, spool.location)}</span>
            </div>
          )}

          <div class="detailrow">
            <Icon name="lock" />
            <span class="grow">{spool.sealed ? 'Sealed' : 'Opened'}</span>
            {!spool.sealed && spool.openedAt && <span class="detailrow__aside">since {shortDate(spool.openedAt)}</span>}
            {/* A refill without a spool is opened by mounting it, below. */}
            {writable && spool.sealed && !grounded && (
              <button type="button" class="btn btn--ghost btn--row" onClick={() => setSealed(spool.id, false)}>
                Open it
              </button>
            )}
          </div>

          {spool.form === 'refill' && (
            <div class="detailrow">
              <Icon name="spool" />
              <span class="grow">
                {spool.mounted ? 'Refill on a reusable spool' : grounded ? 'Refill, no spool yet' : 'Refill'}
                {writable && grounded && (
                  <span class="muted" style={{ display: 'block', fontSize: '12px', marginTop: '2px' }}>
                    {inv.emptySpools === 0
                      ? 'No empty spool free'
                      : `${inv.emptySpools} empty ${inv.emptySpools === 1 ? 'spool' : 'spools'} free`}
                  </span>
                )}
              </span>
              {writable && grounded && (
                <button type="button" class="btn btn--ghost btn--row" disabled={inv.emptySpools === 0} onClick={() => mountRefill(spool.id)}>
                  Mount on spool
                </button>
              )}
            </div>
          )}

          {canBag(spool) && (
            <label class="detailrow" style={{ cursor: writable ? 'pointer' : undefined }}>
              <Icon name="lock" />
              <span class="grow">
                In resealable bag
                {!spool.inBag && (
                  <span class="muted" style={{ display: 'block', fontSize: '12px', marginTop: '2px' }}>
                    {freeBags(inv) === 0
                      ? (inv.resealBags ?? 0) === 0
                        ? 'No bags yet — set how many you own under Manage printers'
                        : `All ${bagsInUse(inv)} bags are in use`
                      : `${freeBags(inv)} of ${inv.resealBags} ${inv.resealBags === 1 ? 'bag' : 'bags'} free`}
                  </span>
                )}
              </span>
              <input
                type="checkbox"
                checked={Boolean(spool.inBag)}
                disabled={!writable || (!spool.inBag && freeBags(inv) === 0)}
                onChange={(e) => setInBag(spool.id, (e.target as HTMLInputElement).checked)}
                style={{ width: '22px', height: '22px', accentColor: 'var(--accent)' }}
              />
            </label>
          )}

          {writable && (
            <a class="detailrow" href={href(`/recolor/${spool.id}`)}>
              <Icon name="spool" />
              <span class="grow">Change colour</span>
              <Icon name="chevronRight" size={16} />
            </a>
          )}
        </div>

        {writable && askReusable && (
          <Note>
            <span style={{ display: 'block' }}>This spool is empty. Was it on a reusable spool?</span>
            <span class="row" style={{ gap: '8px', marginTop: '10px' }}>
              <button
                type="button"
                class="btn btn--row"
                onClick={() => {
                  returnEmptySpool();
                  setAskReusable(false);
                }}
              >
                Yes, keep the spool
              </button>
              <button type="button" class="btn btn--ghost btn--row" onClick={() => setAskReusable(false)}>
                No
              </button>
            </span>
          </Note>
        )}

        {writable && (
          <div class="row" style={{ gap: '9px' }}>
            <button
              type="button"
              class="btn btn--ghost grow"
              onClick={() => {
                markEmpty(spool.id);
                if (asksOnEmpty) setAskReusable(true);
              }}
            >
              Mark empty
            </button>
            <button
              type="button"
              class="btn btn--danger grow"
              onClick={() => {
                if (confirm(`Remove ${spool.colorName} from the inventory?`)) {
                  deleteSpool(spool.id);
                  onClose();
                }
              }}
            >
              Remove
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
