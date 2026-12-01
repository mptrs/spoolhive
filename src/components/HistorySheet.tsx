import type { JSX } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { canUndoPrint, undoPrint } from '../lib/actions';
import { describeEntry, entryTime } from '../lib/history';
import type { Inventory, Spool } from '../lib/types';
import { Icon } from './ui';

/** Everything that happened to one spool, newest first, in a sheet over the spool page. */
export function HistorySheet({
  inv,
  spool,
  writable,
  onClose,
}: {
  inv: Inventory;
  spool: Spool;
  writable: boolean;
  onClose: () => void;
}): JSX.Element {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const entries = [...(spool.history ?? [])].reverse();

  return (
    <dialog
      ref={ref}
      class="sheet"
      aria-labelledby="history-title"
      onClose={onClose}
      // A tap on the dimmed page behind the sheet closes it.
      onClick={(e) => {
        if (e.target === ref.current) ref.current?.close();
      }}
    >
      <div class="sheet__body">
        <div class="sheet__head">
          <h2 id="history-title" class="grow">
            History
          </h2>
          <button type="button" class="iconbtn" aria-label="Close history" onClick={() => ref.current?.close()}>
            <Icon name="close" size={18} />
          </button>
        </div>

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
    </dialog>
  );
}
