// Pure geometry for highlight frames (no chrome.* APIs, unit-tested in tests/lib.test.mjs).
export const ACTIONS = new Set(['click', 'input', 'select', 'toggle']);

const MAX_AREA = 0.6; // a frame around most of the screen says nothing, skip it

/**
 * Pixel box of an event's element on a screenshot, or null when a frame would be wrong or useless.
 * @param e     event with rect (viewport CSS px, plus vw/vh = viewport size at that moment), rectAfter, point
 * @param slot  'before' | 'after'
 * @param img   {width, height, viewportW?, viewportH?}  PNG size (+ fallback viewport size stored with the shot)
 */
export function boxFor(e, slot, img) {
  if (!ACTIONS.has(e.type) || !e.rect || !img?.width || !img?.height) return null;
  let r = e.rect;
  if (slot === 'after') {
    // Only trust the "after" image if we re-measured the element once the UI had settled.
    // rectAfter === null  -> element is gone (dialog closed, page changed): nothing to frame.
    // rectAfter undefined -> recording made before this check existed: cannot tell, so no frame.
    if (!e.rectAfter) return null;
    r = e.rectAfter;
  }
  if (r.exact === false) return null; // cross-origin iframe: offsets unknown
  const vw = r.vw || img.viewportW;
  const vh = r.vh || img.viewportH || vw * (img.height / img.width);
  if (!vw || !vh) return null;
  const sx = img.width / vw;
  const sy = img.height / vh;
  const box = { x: Math.round(r.x * sx), y: Math.round(r.y * sy), w: Math.round(r.w * sx), h: Math.round(r.h * sy) };
  if (box.w < 2 || box.h < 2) return null;
  if (box.x >= img.width || box.y >= img.height || box.x + box.w <= 0 || box.y + box.h <= 0) return null;
  if ((box.w * box.h) / (img.width * img.height) > MAX_AREA) return null;
  if (e.point && e.point.x >= r.x - 2 && e.point.x <= r.x + r.w + 2 && e.point.y >= r.y - 2 && e.point.y <= r.y + r.h + 2) {
    box.click = { x: Math.round(e.point.x * sx), y: Math.round(e.point.y * sy) };
  }
  box.imageWidth = img.width;
  box.imageHeight = img.height;
  return box;
}

/**
 * Which events get a frame on which screenshot.
 * @returns Map(shotId -> [{e, slot}]) in event order. An event is framed on its own "before" shot, and on the
 * "after" shot it owns or shares (several quick actions are merged into one image). "after" is skipped for an
 * event that has a "before" shot – the "before" image is the right place for the frame then.
 */
export function plan(events, paths) {
  const out = new Map();
  const add = (id, e, slot) => { if (!out.has(id)) out.set(id, []); out.get(id).push({ e, slot }); };
  for (const e of events) {
    if (!ACTIONS.has(e.type)) continue;
    const own = paths.get(e.seq);
    const ref = e.shots?.refSeq != null ? paths.get(e.shots.refSeq) : null;
    if (own?.before) add(own.before.id, e, 'before');
    const after = own?.after ?? ref?.after;
    if (after && !own?.before) add(after.id, e, 'after');
  }
  return out;
}
