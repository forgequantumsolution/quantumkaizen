// The one line at the top of a list page: icon and title on the left; filters,
// search and buttons on the right.
//
//   <PageToolbar icon={Beaker} title="Analytes" description="…">
//     <Select … /> <Input … /> <Button>New analyte</Button>
//   </PageToolbar>
//
// Inside a module the header with the module's tabs is already on screen, so the
// controls go to its right end and the title is not repeated. Anywhere else the
// page gets the same header of its own.
import { useLayoutEffect, useState, type ElementType, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import ModuleHeader, { SLOT_ID } from './ModuleHeader';

interface PageToolbarProps {
  icon: ElementType;
  title: string;
  description?: string;
  /** Small note under the title, e.g. a count. */
  meta?: ReactNode;
  children?: ReactNode;
}

export default function PageToolbar({ icon, title, description, meta, children }: PageToolbarProps) {
  // undefined = not looked yet; null = no module header on this page.
  const [slot, setSlot] = useState<HTMLElement | null | undefined>(undefined);
  useLayoutEffect(() => {
    setSlot(document.querySelector<HTMLElement>(`#${SLOT_ID}:not([data-own])`));
  }, []);

  if (slot === undefined) return null;
  if (slot) return createPortal(children, slot);
  return <ModuleHeader icon={icon} title={title} description={description} meta={meta} actions={children ?? null} gutter={false} className="mb-4" />;
}
