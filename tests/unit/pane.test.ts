import { test } from 'vitest';
import assert from 'node:assert/strict';
import { makePane } from '../../src/pane.js';
import { focus, stubEl as el } from './helpers.js';

test('a pane opens over an inert page, its opener expanded and its heading focused', () => {
  const root = el(), heading = el(), opener = el(), page = el(), toast = el();
  const closed: boolean[] = [];
  const pane = makePane(({ root, heading, opener, behind: [page, toast], onClose: () => closed.push(pane.isOpen()) } as any));
  assert.equal(opener.attrs['aria-expanded'], 'false');
  pane.open();
  assert.equal(pane.isOpen(), true);
  assert.deepEqual([page.inert, toast.inert], [true, true]);
  assert.equal(opener.attrs['aria-expanded'], 'true');
  assert.equal(focus.el, heading);
  pane.close();
  assert.equal(pane.isOpen(), false);
  assert.deepEqual([page.inert, toast.inert], [false, false]);
  assert.equal(opener.attrs['aria-expanded'], 'false');
  assert.equal(focus.el, opener);
  assert.deepEqual(closed, [false], 'onClose ran once, after the pane had closed');
});

test('closing a pane that is not open leaves focus and the page alone', () => {
  const root = el(), page = el();
  let closes = 0;
  const pane = makePane(({ root, heading: el(), opener: el(), behind: [page], onClose: () => closes++ } as any));
  page.inert = true;   // some other pane's doing
  focus.el = null;
  pane.close();
  assert.equal(page.inert, true);
  assert.equal(focus.el, null);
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
  assert.equal(focus.el, second);
  // Opened by the other key while open: the first lets go of it.
  pane.open(second as any);
  pane.open(first as any);
  assert.deepEqual([first.attrs['aria-expanded'], second.attrs['aria-expanded']], ['true', 'false']);
  pane.close();
  assert.equal(focus.el, first);
  pane.open();
  assert.equal(first.attrs['aria-expanded'], 'true', 'open() alone is the first key');
});
