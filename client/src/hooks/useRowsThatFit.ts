import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

// Space the table needs besides its rows: header row, pagination bar, and the page's bottom padding.
const CHROME = 48 + 58 + 42;
const MIN_ROWS = 5;
const MAX_ROWS = 50;

const rowsFor = (top: number, rowHeight: number, below: number) =>
  Math.min(MAX_ROWS, Math.max(MIN_ROWS, Math.floor((window.innerHeight - top - CHROME - below) / rowHeight)));

/** Rows per page so a list table fills the window without the page scrolling. `ref` is the box around the table. */
export function useRowsThatFit(ref: RefObject<HTMLElement>, below = 0, rowHeight = 53): number {
  const [rows, setRows] = useState(() => rowsFor(150, rowHeight, below));
  // Tallest average row seen at this window size. It only grows, so pages with
  // rows of different heights cannot make the page size flip back and forth.
  const tallest = useRef(0);
  useLayoutEffect(() => {
    const update = () => {
      if (!ref.current || !ref.current.offsetParent) return; // in a hidden tab: nothing to measure
      // Layout position, which the page's entry animation does not disturb.
      let top = 0;
      for (let el: HTMLElement | null = ref.current; el; el = el.offsetParent as HTMLElement | null) top += el.offsetTop;
      const drawn = Array.from(ref.current.querySelectorAll<HTMLElement>('tr.ant-table-row'), (tr) => tr.offsetHeight);
      if (drawn.length) tallest.current = Math.max(tallest.current, drawn.reduce((a, b) => a + b, 0) / drawn.length);
      setRows(rowsFor(top, tallest.current || rowHeight, below));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(document.body);
    const onResize = () => { tallest.current = 0; update(); };
    window.addEventListener('resize', onResize);
    return () => { observer.disconnect(); window.removeEventListener('resize', onResize); };
  }, [ref, rowHeight, below]);
  return rows;
}
