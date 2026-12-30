// The header every module page shares: icon, title, the module's pages as tabs,
// and room at the right end for the controls of the page in view.
//
//   <ModuleHeader icon={Ruler} title="Calibration" tabs={tabs} />
//
// A page adds its own controls (filters, refresh, an "Add" button) to that same
// row from anywhere below the header:
//
//   <HeaderActions><Button>New sample</Button></HeaderActions>
import { useEffect, useLayoutEffect, useRef, useState, type ElementType, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { cn } from '@/lib/utils';

export interface ModuleTab {
  to: string;
  label: string;
  icon: ElementType;
  /** Active only on exactly this path (for an index page that other tabs sit under). */
  end?: boolean;
  /** Other path prefixes that also count as this tab. */
  activeFor?: string[];
}

interface ModuleHeaderProps {
  icon: ElementType;
  title: string;
  /** Small label above the title, e.g. the module a section belongs to. */
  eyebrow?: string;
  /** Small note under the title. */
  meta?: ReactNode;
  tabs?: ModuleTab[];
  /** Shown in place of the tabs when there are fewer than two. */
  description?: string;
  /** The header normally brings its own page gutter; pass false inside a PageContainer. */
  gutter?: boolean;
  className?: string;
  /** For a module with many tabs: the page's controls take a row of their own, so the tabs keep the full width. */
  controlsBelow?: boolean;
  /** The page's own controls, for a header that belongs to a single page (see PageToolbar). */
  actions?: ReactNode;
}

export const SLOT_ID = 'module-header-actions';

const isActive = (tab: ModuleTab, pathname: string) =>
  tab.end
    ? pathname === tab.to
    : [tab.to, ...(tab.activeFor ?? [])].some((p) => pathname === p || pathname.startsWith(`${p}/`));

export default function ModuleHeader({ icon: Icon, title, eyebrow, meta, tabs = [], description, gutter = true, className, controlsBelow, actions }: ModuleHeaderProps) {
  const { pathname } = useLocation();

  // The tab strip scrolls sideways when the tabs do not fit, so no label is ever
  // cut short. Keep the active tab in view, and let a plain mouse wheel scroll it.
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    navRef.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [pathname]);
  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [tabs.length]);

  return (
    <div className={cn(gutter && 'px-4 sm:px-6 pt-5', className)}>
      <div className="rounded-xl border border-gray-200/80 bg-white shadow-sm overflow-hidden border-l-[3px] border-l-gold-500">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-2.5 py-2">
          <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-gold-400 to-gold-600 text-white flex items-center justify-center shadow-sm shrink-0">
            <Icon size={18} />
          </span>
          <div className="shrink-0 min-w-0">
            {eyebrow && <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400 leading-none">{eyebrow}</p>}
            <h1 className="text-[15px] font-bold text-gray-900 tracking-tight leading-none">{title}</h1>
            {meta && <p className="mt-1 text-[10px] font-medium text-gray-400 leading-none">{meta}</p>}
          </div>

          {tabs.length > 1 ? (
            <>
              <div className="h-6 w-px bg-gray-200 shrink-0 hidden sm:block" />
              {/* Takes the free space and scrolls when the tabs do not fit; never squeezed below 150px (220px on a wide screen) by the page controls, which wrap instead. */}
              <div className="flex-1 min-w-[150px] 2xl:min-w-[220px] -my-1">
                <nav ref={navRef} aria-label={`${title} pages`} className="flex w-fit max-w-full gap-1 p-1 rounded-lg bg-gray-100/80 ring-1 ring-inset ring-gray-200/60 overflow-x-auto scrollbar-none">
                  {tabs.map((t) => {
                    const TabIcon = t.icon;
                    const active = isActive(t, pathname);
                    return (
                      <Link
                        key={t.to}
                        to={t.to}
                        aria-current={active ? 'page' : undefined}
                        className={cn(
                          'shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[13px] font-semibold rounded-md whitespace-nowrap transition-all duration-150',
                          active ? 'bg-white text-gold-700 shadow-sm ring-1 ring-gray-200/80' : 'text-gray-500 hover:text-gray-900 hover:bg-white/70',
                        )}
                      >
                        <TabIcon size={14} className="shrink-0" />
                        <span>{t.label}</span>
                      </Link>
                    );
                  })}
                </nav>
              </div>
            </>
          ) : (
            // The text needs 180px; with less room than that it drops to a second row, which is cut off.
            description && (
              <div className="hidden h-5 min-w-0 flex-1 flex-wrap overflow-hidden md:flex" title={description}>
                <span className="h-5 w-px" aria-hidden />
                <p className="min-w-0 grow basis-[180px] truncate border-l border-gray-200 pl-3 text-[13px] leading-5 text-gray-500">{description}</p>
              </div>
            )
          )}

          {/* Controls of the page in view land here (see HeaderActions). */}
          <div id={SLOT_ID} data-own={actions !== undefined || undefined} className={cn('header-controls ml-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-2 pr-1.5 empty:hidden print:hidden', controlsBelow && 'w-full border-t border-gray-100 pt-2')}>{actions}</div>
        </div>
      </div>
    </div>
  );
}

/** Places a page's controls at the right end of the module header row. Renders nothing when the page has no module header. */
export function HeaderActions({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => { setSlot(document.getElementById(SLOT_ID)); }, []);
  return slot ? createPortal(children, slot) : null;
}
