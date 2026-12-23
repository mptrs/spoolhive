import type { JSX } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { canUndoPrint, undoPrint } from '../lib/actions';
import { describeEntry, entryTime } from '../lib/history';
import type { Inventory, Spool } from '../lib/types';
import { SheetHead } from './Sheet';
import { BackButton } from './ui';

/**
 * Everything that happened to one spool, newest first. It takes the place of the
 * spool inside the same window, with a way back, rather than opening another on top.
 */
export function SpoolHistory({
  inv,
  spool,
  writable,
  minHeight,
  onBack,
  onClose,
}: {
  inv: Inventory;
  spool: Spool;
  writable: boolean;
  /** As tall as the spool it replaces, so the window does not jump. */
  minHeight: number;
  onBack: () => void;
  onClose: () => void;
}): JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    ref.current?.closest('dialog')?.scrollTo(0, 0);
    ref.current?.querySelector('button')?.focus();
  }, []);

  const entries = [...(spool.history ?? [])].reverse();

  return (
    <div ref={ref} style={{ minHeight: `${minHeight}px` }}>
      <SheetHead closeLabel="Close spool" onClose={onClose}>
        <BackButton label={`Back to ${spool.colorName}`} onBack={onBack} />
        <div class="grow">
          <h2 id="spool-title">History</h2>
          <div style={{ fontSize: '13px', color: 'var(--dim)', marginTop: '2px' }}>
            {spool.colorName} · {spool.brand} {spool.material}
          </div>
        </div>
      </SheetHead>

      {entries.length === 0 ? (
        <div class="empty">Nothing logged for this spool yet.</div>
      ) : (
        <ol class="history">
          {entries.map((e) => (
            <li key={e.id} class="history__row" data-undone={e.undone || undefined}>
              <span class="history__time mono">{entryTime(e.at)}</span>
              <span class="grow history__what">
                {describeEntry(inv, e)}
                {e.kind === 'print' && e.grams !== undefined && (
                  <>
                    {' '}
                    <span class="mono history__grams">−{Math.round(e.grams)}{'\u202F'}g</span>
                  </>
                )}
                {e.undone && <span class="history__note">Undone</span>}
              </span>
              {e.kind === 'print' && !e.undone && e.leftG !== undefined && <span class="mono history__left">{e.leftG}{'\u202F'}g</span>}
              {writable && canUndoPrint(inv, spool, e) && (
                <button
                  type="button"
                  class="btn btn--ghost btn--row"
                  aria-label={`Undo print of ${Math.round(e.grams ?? 0)} g, ${entryTime(e.at)}`}
                  onClick={() => undoPrint(spool.id, e.id)}
                >
                  Undo
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
