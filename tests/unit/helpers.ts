// Shared fixtures for the Vitest unit specs, mirroring tests/e2e/helpers.ts.
import { vi } from 'vitest';

/** A Map-backed stand-in for localStorage. Returns `null` for a missing key, the
 * way the real thing does — several tests depend on that rather than `undefined`. */
export function memStore(): Pick<Storage,'getItem'|'setItem'|'removeItem'> {
  const m = new Map();
  return {
    getItem: k => m.has(k) ? m.get(k) : null,
    setItem: (k, v) => m.set(k, v),
    removeItem: k => { m.delete(k); },
  };
}

/** A memStore already holding `key`: a string as is, anything else as JSON. */
export function storeWith(key: string, value: unknown): ReturnType<typeof memStore> {
  const store = memStore();
  store.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
  return store;
}

/** A store whose every call throws, as Safari's private mode or a full quota does. */
export function throwingStore(): Pick<Storage,'getItem'|'setItem'|'removeItem'> {
  const boom = (): never => { throw new Error('SecurityError'); };
  return { getItem: boom, setItem: boom, removeItem: boom };
}

/** A running FNV-1a hash, to pin a long run of output to one number. */
export function fnv(): { eat(s: string): void; readonly value: number; } {
  let h = 0x811c9dc5;
  return {
    eat(s) { for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); },
    get value() { return h >>> 0; },
  };
}

/** Where the last stubEl() focused went; tests reset it to null. */
export const focus: { el: unknown } = { el: null };

/** A stand-in element with the members pane.ts and subpage.ts touch: attributes, inert, hidden,
 * style, dataset, click listeners, and focus, which lands in `focus.el`. */
export function stubEl(name = '') {
  const attrs: Record<string,string> = {};
  const clicks: (() => void)[] = [];
  const e = {
    name, hidden: true, inert: false, scrollTop: 40, style: { display: 'none' }, dataset: ({} as Record<string,string>),
    attrs, checked: (null as unknown),
    setAttribute: (k: string, v: string) => { attrs[k] = v; },
    hasAttribute: (k: string) => k in attrs,
    addEventListener: (type: string, fn: () => void) => { if (type === 'click') clicks.push(fn); },
    click: () => { for (const f of clicks) f(); },
    focus: () => { focus.el = e; },
    querySelector: () => e.checked,
  };
  return e;
}

/** Stubs the globals a background's frame loop touches: `document` (with `extra` members), whose
 * listeners `fire` calls; a ResizeObserver that `resize` fires; and animation frames that `frame`
 * runs. Undo with vi.unstubAllGlobals(). */
export function stubFrames(extra: object = {}) {
  const listeners = new Map<string, Set<unknown>>();
  let frameCb: ((t: number) => void) | null = null, observed: (() => void) | null = null;
  const doc = {
    hidden: false,
    addEventListener: (t: string, f: unknown) => { (listeners.get(t) ?? listeners.set(t, new Set()).get(t)!).add(f); },
    removeEventListener: (t: string, f: unknown) => { listeners.get(t)?.delete(f); },
    ...extra,
  };
  vi.stubGlobal('document', doc);
  vi.stubGlobal('ResizeObserver', class { constructor(f: () => void) { observed = f; } observe() {} disconnect() {} });
  vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => { frameCb = f; return 1; });
  vi.stubGlobal('cancelAnimationFrame', () => { frameCb = null; });
  vi.stubGlobal('devicePixelRatio', 1);
  return {
    listeners,
    fire: (t: string, e: object) => listeners.get(t)?.forEach(f => (f as (e: object) => void)(e)),
    frame: (t: number) => frameCb?.(t),
    resize: () => observed?.(),
  };
}
