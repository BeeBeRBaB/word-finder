// A page inside the Settings card, opened from a row on the main page: it takes the card's
// place until Back returns to that row. Owns no setting; main.ts reads and writes those.

/** `card` holds the main page and every subpage; `name` is what card[data-page] says while open;
 * `onOpen` runs before the page shows, to fill it. `row` is a function when the row is
 * re-rendered: it is then looked up each time, and main.ts opens the page itself.
 * `focus` picks where focus lands instead of the current choice. `onBack`, where given, is what Back
 * does instead of returning to the main page, as for a page opened from outside Settings. */
export type SubpageEls = {card:HTMLElement, page:HTMLElement, row:HTMLElement|(() => HTMLElement|null), back:HTMLElement,
  name:string, onOpen?:() => void, focus?:() => HTMLElement|null, onBack?:() => void};

export function makeSubpage({ card, page, row, back, name, onOpen, focus, onBack }: SubpageEls) {
  const rowEl = (): HTMLElement|null => (typeof row === 'function' ? row() : row);
  const isOpen = (): boolean => card.dataset.page === name;

  /** Focus lands on the current choice, so arrow keys move through the choices at once. */
  function open(): void {
    onOpen?.();
    card.dataset.page = name;
    page.hidden = false;
    rowEl()?.setAttribute('aria-expanded', 'true');
    card.scrollTop = 0;
    const on = focus ? focus() : (page.querySelector('input:checked') as HTMLElement|null);
    (on ?? back).focus({ preventScroll: true });
  }
  /** Back to the main page. `refocus` is false when the whole pane is closing. */
  function close(refocus: boolean = true): void {
    if (!isOpen()) return;
    delete card.dataset.page;
    page.hidden = true;
    const r = rowEl();
    // A row redrawn while the page was open (Sign in, now Sign out) never controlled it.
    if (r?.hasAttribute('aria-expanded')) r.setAttribute('aria-expanded', 'false');
    if (refocus) r?.focus({ preventScroll: true });
  }
  if (typeof row !== 'function') {
    row.setAttribute('aria-expanded', 'false');
    row.addEventListener('click', open);
  }
  back.addEventListener('click', () => { if (onBack) onBack(); else close(); });
  return { open, close, isOpen };
}
