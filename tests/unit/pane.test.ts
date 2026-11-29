import { test } from 'vitest';
import assert from 'node:assert/strict';
import { makePane } from '../../src/pane.js';

let focused: any = null;
/** A stand-in element: just the style, attributes, inert flag and focus pane.ts uses. */
function el() {
  const attrs: Record<string,string> = {};
  const e = {
    style: { display: 'none' }, inert: false, attrs,
    setAttribute: (k: string, v: string) => { attrs[k] = v; },
    focus: () => { focused = e; },
  };
  return e;
}

test('a pane opens over an inert page, its opener expanded and its heading focused', () => {
  const root = el(), heading = el(), opener = el(), page = el(), toast = el();
  const closed: boolean[] = [];
  const pane = makePane(({ root, heading, opener, behind: [page, toast], onClose: () => closed.push(pane.isOpen()) } as any));
  assert.equal(opener.attrs['aria-expanded'], 'false');
  pane.open();
  assert.equal(pane.isOpen(), true);
  assert.deepEqual([page.inert, toast.inert], [true, true]);
  assert.equal(opener.attrs['aria-expanded'], 'true');
  assert.equal(focused, heading);
  pane.close();
  assert.equal(pane.isOpen(), false);
  assert.deepEqual([page.inert, toast.inert], [false, false]);
  assert.equal(opener.attrs['aria-expanded'], 'false');
  assert.equal(focused, opener);
  assert.deepEqual(closed, [false], 'onClose ran once, after the pane had closed');
});

test('closing a pane that is not open leaves focus and the page alone', () => {
  const root = el(), page = el();
  let closes = 0;
  const pane = makePane(({ root, heading: el(), opener: el(), behind: [page], onClose: () => closes++ } as any));
  page.inert = true;   // some other pane's doing
  focused = null;
  pane.close();
  assert.equal(page.inert, true);
  assert.equal(focused, null);
  assert.equal(closes, 0);
});

test('a pane two keys open marks and refocuses whichever key opened it', () => {
  const root = el(), heading = el(), first = el(), second = el();
  const pane = makePane(({ root, heading, opener: [first, second] } as any));
  assert.deepEqual([first.attrs['aria-expanded'], second.attrs['aria-expanded']], ['false', 'false']);
  pane.open(second as any);
  assert.deepEqual([first.attrs['aria-expanded'], second.attrs['aria-expanded']], ['false', 'true']);
  pane.close();
  assert.equal(second.attrs['aria-expanded'], 'false');
  assert.equal(focused, second);
  // Opened by the other key while open: the first lets go of it.
  pane.open(second as any);
  pane.open(first as any);
  assert.deepEqual([first.attrs['aria-expanded'], second.attrs['aria-expanded']], ['true', 'false']);
  pane.close();
  assert.equal(focused, first);
  pane.open();
  assert.equal(first.attrs['aria-expanded'], 'true', 'open() alone is the first key');
});
