// Runs before every client test file.
import * as matchers from '@testing-library/jest-dom/matchers';
import { afterEach, expect } from 'vitest';
import { cleanup } from '@testing-library/react';

// toBeInTheDocument, toBeDisabled, ... Registered here rather than through
// '@testing-library/jest-dom/vitest', which only works when vitest is installed
// next to it (it is not, in this workspace layout). Types: ./jest-dom.d.ts.
expect.extend(matchers);

// Node 22+ ships its own (unusable without a flag) localStorage and sessionStorage
// globals, which hide the ones from jsdom. Put jsdom's back.
const dom = (globalThis as unknown as { jsdom?: { window: Window } }).jsdom;
if (dom) {
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    Object.defineProperty(globalThis, name, { configurable: true, value: dom.window[name] });
  }
}

// antd reads these; jsdom does not have them.
if (!window.matchMedia) {
  window.matchMedia = (query: string) => ({
    matches: false, media: query, onchange: null,
    addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  }) as MediaQueryList;
}
if (!('ResizeObserver' in window)) {
  (window as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
}

// antd asks for the style of pseudo-elements, which jsdom reports as "not implemented" on every call.
const getComputedStyle = window.getComputedStyle.bind(window);
window.getComputedStyle = (element: Element) => getComputedStyle(element);

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});
