import { useLayoutEffect, useRef } from 'preact/hooks';

/**
 * Publishes a sticky header's height on its screen as --header-h, so headings
 * further down can stick just under it. It changes as the header wraps or
 * gains a bar, hence the observer.
 */
export function useHeaderHeight<T extends HTMLElement>(): { current: T | null } {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const header = ref.current;
    const screen = header?.parentElement;
    if (!header || !screen) return;
    const update = (): void => screen.style.setProperty('--header-h', `${header.offsetHeight}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);
  return ref;
}
