import assert from 'node:assert/strict';
import { test } from 'node:test';
const R = new URL('../lib/', import.meta.url).href;
const N = await import(R + 'normalize.js');
const A = await import(R + 'align.js');
const T = await import(R + 'transcript.js');

test('phonetic keys match across scripts', () => {
  assert.equal(N.phoneticKey('пёрчез ордер'), N.phoneticKey('Purchase Order'));
  assert.equal(N.phoneticKey('лаунчпад'), N.phoneticKey('Launchpad'));
});
test('fuzzy replacement uses only reference terms, logs changes', () => {
  const refs = N.buildReferences({ glossaryText: 'Purchase Order\nLaunchpad\nфиори | фиорри => Fiori', events: [] });
  const out = N.normalizeTranscript([{ id: 0, text: 'Открываю лаунчпад и создаю пёрчез ордер, потом фиори.' }], refs);
  const s = out.segments[0];
  assert.equal(s.text, 'Открываю Launchpad и создаю Purchase Order, потом Fiori.');
  assert.deepEqual(s.changes.map((c) => c.kind), ['fuzzy', 'fuzzy', 'alias']);
});
test('numbers and unknown words are never changed or invented', () => {
  const refs = N.buildReferences({ glossaryText: 'Purchase Order' });
  const txt = 'Документ 4500012345 создан, поставщик Иванов, заказ готов.';
  const s = N.normalizeTranscript([{ id: 0, text: txt }], refs).segments[0];
  assert.equal(s.text, txt);
  assert.equal(s.changes.length, 0);
});
test('short terms need alias, not fuzzy', () => {
  const refs = N.buildReferences({ glossaryText: 'Fiori' });
  assert.equal(N.normalizeTranscript([{ id: 0, text: 'машина фара горит' }], refs).segments[0].text, 'машина фара горит');
});
test('UI labels become terms but not ones with long digit runs', () => {
  const t = N.termsFromEvents([{ type: 'click', label: 'Create Purchase Order' }, { type: 'click', label: 'Order 4500012345' }, { type: 'input', label: 'Password', masked: true }]);
  assert.deepEqual(t, ['Create Purchase Order']);
});
test('design term extraction + prompt', () => {
  const d = N.extractDesignTerms('The field "Plant" maps to WERKS. Use Material Document and GoodsReceipt. The FM_CREATE_PO is called.');
  for (const x of ['Plant', 'WERKS', 'Material Document', 'GoodsReceipt', 'FM_CREATE_PO']) assert.ok(d.includes(x), x);
  const p = N.buildPrompt(N.buildReferences({ glossaryText: 'Purchase Order', designText: 'WERKS' }));
  assert.match(p, /^SAP Fiori: Purchase Order, WERKS\.$/);
});
test('alignment relations', () => {
  const events = [{ seq: 1, t: 10_000, type: 'click' }, { seq: 2, t: 14_000, type: 'click' }, { seq: 3, t: 60_000, type: 'click' }];
  const segs = [{ id: 0, start: 1, end: 3 }, { id: 1, start: 30, end: 31 }];
  const r = A.alignSegments(segs, events, { audioStartedAt: 9_000, sessionStartedAt: 8_000 });
  assert.equal(r.segments.get(0).events[0].relation, 'during'); // 10_000 within 10_000..12_000
  assert.equal(r.segments.get(0).events[0].seq, 1);
  assert.equal(r.segments.get(0).events[1].relation, 'after_speech'); // 14_000 is 2s after end 12_000
  assert.equal(r.segments.get(1).events.length, 0);
  assert.equal(r.segments.get(1).nearest.distant, true);
  assert.equal(r.segments.get(0).sessionStartMs, 2000);
  assert.equal(r.events.get(3), undefined);
});
test('srt/txt', () => {
  const segs = [{ start: 0.5, end: 3661.25, text: 'Привет' }];
  assert.equal(T.srtTime(3661.25), '01:01:01,250');
  assert.equal(T.toSrt(segs), '1\n00:00:00,500 --> 01:01:01,250\nПривет\n');
  assert.match(T.toTxt(segs), /^\[00:00\.5\] Привет\n$/);
});

const H = await import(R + 'highlight.js');
const img = { width: 3420, height: 1792 }; // retina PNG
const click = (o = {}) => ({ seq: 1, type: 'click', rect: { x: 100, y: 200, w: 200, h: 30, exact: true, vw: 1710, vh: 896 }, point: { x: 150, y: 215 }, ...o });

test('frame: scale comes from the viewport stored with the event', () => {
  const b = H.boxFor(click(), 'before', img);
  assert.deepEqual([b.x, b.y, b.w, b.h], [200, 400, 400, 60]);
  assert.deepEqual(b.click, { x: 300, y: 430 });
});
test('frame: "after" needs a re-measured rect; missing or gone means no frame', () => {
  assert.equal(H.boxFor(click(), 'after', img), null); // old recording, cannot know
  assert.equal(H.boxFor(click({ rectAfter: null }), 'after', img), null); // element vanished (dialog closed)
  const moved = click({ rectAfter: { x: 500, y: 300, w: 100, h: 20, exact: true, vw: 1710, vh: 896 } });
  assert.deepEqual([H.boxFor(moved, 'after', img).x, H.boxFor(moved, 'after', img).y], [1000, 600]);
  assert.equal(H.boxFor(moved, 'after', img).click, undefined); // click point is outside the moved element
});
test('frame: skips huge, tiny, off-screen and cross-origin boxes', () => {
  const r = (o) => click({ rect: { x: 0, y: 0, w: 1710, h: 800, exact: true, vw: 1710, vh: 896, ...o } });
  assert.equal(H.boxFor(r({}), 'before', img), null); // covers most of the screen
  assert.equal(H.boxFor(r({ w: 0.5, h: 0.5 }), 'before', img), null);
  assert.equal(H.boxFor(r({ x: 5000, w: 50, h: 20 }), 'before', img), null);
  assert.equal(H.boxFor(r({ w: 50, h: 20, exact: false }), 'before', img), null);
  assert.equal(H.boxFor({ seq: 1, type: 'navigation', rect: {} }, 'before', img), null);
});
test('plan: before image first; shared after image gets every action; before-shot events not framed on after', () => {
  const e1 = click({ seq: 1, shots: { refSeq: 2 } });
  const e2 = click({ seq: 2, shots: {} });
  const e3 = click({ seq: 3, shots: {} });
  const paths = new Map([
    [2, { step: 1, after: { id: 'A' } }],
    [3, { step: 2, before: { id: 'B' }, after: { id: 'C' } }],
  ]);
  const p = H.plan([e1, e2, e3], paths);
  assert.deepEqual(p.get('A').map((x) => [x.e.seq, x.slot]), [[1, 'after'], [2, 'after']]);
  assert.deepEqual(p.get('B').map((x) => [x.e.seq, x.slot]), [[3, 'before']]);
  assert.equal(p.get('C'), undefined);
});
