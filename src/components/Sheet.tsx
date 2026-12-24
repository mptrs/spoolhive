import type { ComponentChildren, JSX } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { Icon } from './ui';

/**
 * A window that rises from the bottom over the current screen. It is open for as
 * long as it is rendered, so Esc, a tap beside it and the close button only ask
 * the parent to take it away.
 */
export function Sheet({
  labelledby,
  onClose,
  children,
}: {
  labelledby: string;
  onClose: () => void;
  children: ComponentChildren;
}): JSX.Element {
  const ref = useRef<HTMLDialogElement>(null);
  const gone = useRef(false);
  const pressedBeside = useRef(false);

  // A layout effect, so closing happens before the window leaves the page: after
  // that there is no focus left to hand back.
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => {
      // Closing, rather than just disappearing, hands focus back to what opened it.
      gone.current = true;
      dialog?.close();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      class="sheet"
      aria-labelledby={labelledby}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // The browser may close it regardless of the above.
      onClose={() => {
        if (!gone.current) onClose();
      }}
      // Only a press that also started beside it: selecting text in a field can end out there.
      onPointerDown={(e) => {
        pressedBeside.current = e.target === ref.current;
      }}
      onClick={(e) => {
        if (e.target === ref.current && pressedBeside.current) onClose();
      }}
    >
      <div class="sheet__body">{children}</div>
    </dialog>
  );
}

export function SheetHead({
  closeLabel,
  onClose,
  children,
}: {
  closeLabel: string;
  onClose: () => void;
  children: ComponentChildren;
}): JSX.Element {
  return (
    <div class="sheet__head">
      {children}
      <button type="button" class="iconbtn" aria-label={closeLabel} onClick={onClose}>
        <Icon name="close" size={18} />
      </button>
    </div>
  );
}
