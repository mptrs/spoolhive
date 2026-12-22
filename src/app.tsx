import type { JSX } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { back, match, navigate, useRoute } from './lib/router';
import { canEdit, useApp } from './lib/store';
import { Printers } from './routes/Printers';
import { Inventory } from './routes/Inventory';
import { Reorder } from './routes/Reorder';
import { SpoolSheet } from './routes/SpoolDetail';
import { AddSpool } from './routes/AddSpool';
import { PrinterList } from './routes/PrinterList';
import { PrinterEdit } from './routes/PrinterEdit';
import { LoadSlot } from './routes/LoadSlot';
import { Recolor } from './routes/Recolor';
import { Connect } from './routes/Connect';
import { Sidebar } from './components/Sidebar';

/** Routes that exist only to change something; there is nothing to see on them. */
const EDIT_ONLY = ['/add', '/printer/:id', '/load/:printer/:slot', '/recolor/:id'];

const isEditOnly = (path: string): boolean => EDIT_ONLY.some((pattern) => match(pattern, path) !== null);

export function App(): JSX.Element {
  const path = useRoute();
  const { loading, inv } = useApp();
  // Only block on the very first load, when there is nothing cached to show.
  const starting = loading && inv.printers.length === 0 && inv.spools.length === 0;

  // A spool has its own URL, so Back closes it and a link to it works, but it opens
  // over the screen it was picked from. Edit screens do not count: coming back from
  // changing a colour, or landing on a spool just added, the overview belongs behind it.
  const spool = match('/spool/:id', path);
  const behind = useRef('/inventory');
  if (!spool && !isEditOnly(path)) behind.current = path;
  const screen = spool ? behind.current : path;

  return (
    <div class="shell">
      <Sidebar path={screen} />
      <div class="shell__main">
        <Routes path={screen} starting={starting} />
      </div>
      {spool && !starting && <SpoolSheet id={spool.id} onClose={() => back(screen)} />}
    </div>
  );
}

function Routes({ path, starting }: { path: string; starting: boolean }): JSX.Element {
  const writable = canEdit(useApp());

  // A typed URL or an old link should not land on a screen that cannot work.
  // Replace rather than push, so Back does not bounce straight into it again.
  const blocked = !writable && isEditOnly(path);
  useEffect(() => {
    if (blocked) navigate('/', { replace: true });
  }, [blocked]);

  // The page scrolls, so a new screen would open at the old one's scroll position.
  useLayoutEffect(() => window.scrollTo(0, 0), [path]);
  if (blocked) return <div class="screen" />;

  if (starting) {
    return (
      <div class="screen">
        <div class="screen__body">
          <div class="empty">Loading inventory…</div>
        </div>
      </div>
    );
  }

  const printer = match('/printer/:id', path);
  if (printer) return <PrinterEdit id={printer.id} />;

  const load = match('/load/:printer/:slot', path);
  if (load) return <LoadSlot printerId={load.printer} slot={Number(load.slot)} />;

  const recolor = match('/recolor/:id', path);
  if (recolor) return <Recolor id={recolor.id} />;

  switch (path) {
    case '/inventory':
      return <Inventory />;
    case '/reorder':
      return <Reorder />;
    case '/add':
      return <AddSpool />;
    case '/printers':
      return <PrinterList />;
    case '/connect':
      return <Connect />;
    default:
      return <Printers />;
  }
}
