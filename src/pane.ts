// A modal pane over the page: New game, Levels and Settings. Shown by style; while it shows, the
// page under it is inert, as its aria-modal says, and the button that opened it reads expanded.

/**
 * Focus goes to the heading on open, never a control: a select focused from a tap opens at once
 * on an iPhone. On close it goes back to the key that opened it, or it is left on a hidden element.
 * @param els
 *   `opener` is every key that opens the pane, the first the one `open()` assumes; `behind` is the
 *   page under the pane; `onClose` runs once the pane has closed.
 */
export function makePane({ root, heading, opener, behind = [], onClose }: { root: HTMLElement; heading: HTMLElement; opener?: HTMLElement|HTMLElement[]; behind?: HTMLElement[]; onClose?: () => void; }) {
  const openers = opener ? ([] as HTMLElement[]).concat(opener) : [];
  // The key that opened it this time: the one that reads expanded, and takes focus back.
  let by: HTMLElement|undefined = openers[0];
  const isOpen = (): boolean => root.style.display === 'flex';
  function show(on: boolean): void {
    root.style.display = on ? 'flex' : 'none';
    for (const el of behind) el.inert = on;
    by?.setAttribute('aria-expanded', String(on));
    (on ? heading : by)?.focus({ preventScroll: true });
  }
  for (const o of openers) o.setAttribute('aria-expanded', 'false');
  return {
    isOpen,
    /** @param from the key that opened it, when not the first opener */
    open: (from: HTMLElement|undefined = openers[0]): void => {
      if (isOpen() && by !== from) by?.setAttribute('aria-expanded', 'false');
      by = from;
      show(true);
    },
    close: (): void => { if (isOpen()) { show(false); onClose?.(); } },
  };
}
