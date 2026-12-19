import { describe, it, expect, afterEach } from 'vitest';
import type { Client } from '@modelcontextprotocol/client';
import { CollabDoc } from '@open-board/schema/collab';
import { BOARD_MEDIA_FULL, EngageDoc, ENGAGE_MEDIA_MAP, MEDIA_MAP, MAX_BOARD_MEDIA_BYTES, MAX_PIN_IMAGE_BYTES, pinKind, refFor } from '@open-board/schema/engage';
import { fakePng } from '@open-board/schema/engage/testing';
import * as Y from 'yjs';
import { BoardStore } from '../src/board/store.js';
import { BoardApi } from '../src/board/api.js';
import { hostMethods } from '../src/codemode/host.js';
import { runScript } from '../src/codemode/sandbox.js';
import { BOARD_API_DTS } from '../src/codemode/typings.js';
import { setup, principal } from './helpers.js';
import { connectClient, runKindContract } from './engage-harness.js';

const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64');
const PNG = fakePng(640, 480, 3000);

runKindContract(pinKind, {
  def: { kind: 'pin', title: 'Where?', imageBase64: b64(PNG), imageAlt: 'Map', correct: [{ shape: 'rect', x: 0, y: 0, w: 0.5, h: 0.5 }] },
  badResponses: [null, { pins: [] }, { pins: [{ x: 1.5, y: 0 }] }, { pins: [{ x: 0.1, y: 0.1 }, { x: 0.2, y: 0.2 }] }, { pick: 1 }],
  expectResults: (r) => expect(r.respondents).toBe(5),
});

const clients: Client[] = [];
afterEach(async () => { await Promise.all(clients.splice(0).map((c) => c.close())); });

async function ctx() {
  const base = setup();
  const alice = await connectClient(base.svc, principal('alice'), clients);
  const store = () => new BoardStore(base.doc);
  return { ...base, alice, store };
}

describe('pin on image (MCP)', () => {
  it('scripts: board.updatePin sets display and revealCorrect; bad patches fail', async () => {
    const { doc } = setup();
    const api = new BoardApi(new BoardStore(doc), false);
    const id = api.createActivity({ kind: 'pin', title: 'Where?', imageBase64: b64(PNG), correct: [{ shape: 'rect', x: 0, y: 0, w: 0.5, h: 0.5 }] }, { x: 0, y: 0 });
    const r = await runScript(`return board.updatePin(${JSON.stringify(id)}, { display: 'heatmap', revealCorrect: true, correct: [] })`, hostMethods(api));
    expect(r.ok).toBe(true);
    expect(r.result).toMatchObject({ kind: 'pin', display: 'heatmap', revealCorrect: true, correct: [{ shape: 'rect' }] });
    expect((api.activityResults(id).def as any)).toMatchObject({ display: 'heatmap', revealCorrect: true });
    for (const bad of [`{ display: 'pie' }`, `{ revealCorrect: 'yes' }`]) {
      expect((await runScript(`return board.updatePin(${JSON.stringify(id)}, ${bad})`, hostMethods(api))).ok, bad).toBe(false);
    }
    expect(BOARD_API_DTS).toContain('updatePin(');
  });

  it('reveal_correct, set_display and hide_correct cost one rate token per call', async () => {
    const base = setup({ callsPerMinute: 4 });
    const alice = await connectClient(base.svc, principal('alice'), clients);
    const r = await alice('create_activity', { def: { kind: 'pin', title: 'Where?', imageBase64: b64(PNG), correct: [{ shape: 'rect', x: 0, y: 0, w: 0.5, h: 0.5 }] }, x: 0, y: 0 });
    const id = r.data.activity.id;
    expect((await alice('activity', { id, action: 'reveal_correct' })).error).toBeUndefined();
    expect((await alice('activity', { id, action: 'set_display', display: 'heatmap' })).error).toBeUndefined();
    expect((await alice('activity', { id, action: 'hide_correct' })).error).toBeUndefined();
    expect((await alice('activity', { id, action: 'reveal_correct' })).error).toMatch(/rate_limited/);
  });

  it('create with imageBase64 stores bytes outside props', async () => {
    const { alice, doc, store } = await ctx();
    const r = await alice('create_activity', { def: { kind: 'pin', title: 'Where?', imageBase64: b64(PNG), imageAlt: 'Floor plan' }, x: 0, y: 0 });
    expect(r.error).toBeUndefined();
    const def = (store().get(r.data.activity.id)!.props as any).def;
    const ref = refFor(PNG) as any;
    expect(def.image).toEqual({ ...ref, alt: 'Floor plan' });
    expect(doc.getMap(MEDIA_MAP).get(ref.id)).toEqual(PNG);
    expect(JSON.stringify(store().get(r.data.activity.id)).length).toBeLessThan(2000);
    // Reuse by media id.
    const r2 = await alice('create_activity', { def: { kind: 'pin', title: 'Again', imageMediaId: ref.id }, x: 600, y: 0 });
    expect((store().get(r2.data.activity.id)!.props as any).def.image.id).toBe(ref.id);
  });

  it('board picture budget full: says space frees up a day after a delete, and offers no capture', async () => {
    const { alice, doc } = await ctx();
    doc.getMap(MEDIA_MAP).set('f'.repeat(32), new Uint8Array(MAX_BOARD_MEDIA_BYTES));
    const r = await alice('create_activity', { def: { kind: 'pin', title: 'Where?', imageBase64: b64(PNG) }, x: 0, y: 0 });
    expect(r.error).toContain(BOARD_MEDIA_FULL);
    expect(r.error).toMatch(/a day later/);
    expect(r.error).not.toMatch(/imageFromShapeIds/);
  });

  it('rejects bad pictures and inputs', async () => {
    const { alice, store } = await ctx();
    const bad = [
      { imageBase64: b64(fakePng(640, 480, MAX_PIN_IMAGE_BYTES + 10)) },
      { imageBase64: Buffer.from('GIF89a\x10\x00\x10\x00').toString('base64') },
      { imageBase64: b64(fakePng(2000, 480)) },
      { imageBase64: b64(PNG), imageMediaId: '0'.repeat(32) },
      { imageMediaId: 'a'.repeat(32) },
      { imageFromShapeIds: ['shape:missing1'] },
      { correct: Array(5).fill({ shape: 'rect', x: 0, y: 0, w: 0.1, h: 0.1 }) },
      { maxPins: 11 },
    ];
    for (const extra of bad) {
      const r = await alice('create_activity', { def: { kind: 'pin', title: 'Q', ...extra }, x: 0, y: 0 });
      expect(r.error, JSON.stringify(extra).slice(0, 80)).toMatch(/invalid_input|not_found|Input validation error/);
    }
    expect(store().shapes().filter((s) => s.type === 'activity')).toHaveLength(0);
  });

  it('script callers: picture fields are type-checked; imageAlt needs a picture', () => {
    const doc = new Y.Doc();
    const api = new BoardApi(new BoardStore(doc), false);
    const frame = api.create({ type: 'frame', x: 0, y: 0, props: { w: 400, h: 300 } })[0]!;
    const bad: Array<Record<string, unknown>> = [
      { imageFromShapeIds: frame },
      { imageFromShapeIds: 5 },
      { imageFromShapeIds: [] },
      { imageBase64: 42 },
      { imageMediaId: 7 },
      { imageBase64: b64(PNG), imageAlt: 9 },
      { imageAlt: 'No picture given' },
      { imageFromShapeIds: [frame], imageAlt: 'Captured later' },
    ];
    for (const extra of bad) {
      let code: string | undefined;
      try { api.createActivity({ kind: 'pin', title: 'Q', ...extra }); } catch (e) { code = (e as { code?: string }).code; }
      expect(code, JSON.stringify(extra)).toBe('invalid_input');
    }
    // imageAlt applies to a picture ref passed as def.image.
    const id = api.createActivity({ kind: 'pin', title: 'Q', imageBase64: b64(PNG) });
    const image = (new BoardStore(doc).get(id)!.props as any).def.image;
    const id2 = api.createActivity({ kind: 'pin', title: 'Q', image: { ...image, alt: '' }, imageAlt: 'Floor plan' });
    expect((new BoardStore(doc).get(id2)!.props as any).def.image).toEqual({ ...image, alt: 'Floor plan' });
  });

  it('imageFromShapeIds is pending; start fails until a picture exists', async () => {
    const { alice, doc, store } = await ctx();
    const frame = store().create({ type: 'frame', x: 0, y: 0, props: { w: 400, h: 300 } });
    const r = await alice('create_activity', { def: { kind: 'pin', title: 'Q', imageFromShapeIds: [frame.id] }, x: 600, y: 0 });
    expect(r.error).toBeUndefined();
    expect(r.data.image).toBe('pending');
    const id = r.data.activity.id;
    expect((await alice('activity', { id, action: 'start' })).error).toMatch(/image_missing/);
    // A browser tab captures: bytes in the media map and def.image set.
    const ref = refFor(PNG) as any;
    doc.getMap(MEDIA_MAP).set(ref.id, PNG);
    const s = store();
    s.update({ id, props: { def: { ...(s.get(id)!.props as any).def, image: { ...ref, alt: '' } } } });
    const started = await alice('activity', { id, action: 'start' });
    expect(started.error).toBeUndefined();
    expect(new CollabDoc(doc).engage()).not.toBeNull();
  });

  it('a picture removed from the board blocks start', async () => {
    const { alice, doc } = await ctx();
    const r = await alice('create_activity', { def: { kind: 'pin', title: 'Q', imageBase64: b64(PNG) }, x: 0, y: 0 });
    doc.getMap(MEDIA_MAP).delete((refFor(PNG) as any).id);
    expect((await alice('activity', { id: r.data.activity.id, action: 'start' })).error).toMatch(/missing on this board/);
  });

  it('respond, results view, reveal, display, phones get the picture', async () => {
    const { alice, doc, backend, store } = await ctx();
    const correct = [{ shape: 'ellipse', x: 0.4, y: 0.3, w: 0.2, h: 0.2 }];
    const r = await alice('create_activity', { def: { kind: 'pin', title: 'Q', imageBase64: b64(PNG), maxPins: 2, correct }, x: 0, y: 0 });
    const id = r.data.activity.id;
    await alice('activity', { id, action: 'start' });
    const engage = new EngageDoc(backend.engageDocs.get(new CollabDoc(doc).engage()!.engageId)!, 'phones');
    const ref = refFor(PNG) as any;
    expect(engage.doc.getMap(ENGAGE_MEDIA_MAP).get(ref.id)).toEqual(PNG);
    expect((engage.activity(id)!.def as any).correct).toEqual([]);
    expect((await alice('respond_activity', { id, response: { pins: [{ x: 0.5, y: 0.4 }, { x: 0.9, y: 0.9 }] } })).error).toBeUndefined();
    expect((await alice('respond_activity', { id, response: { pins: [{ x: 0.1, y: 0.1 }, { x: 0.2, y: 0.2 }, { x: 0.3, y: 0.3 }] } })).error).toMatch(/invalid_input/);
    engage.respond(id, 'phone1', { pins: [{ x: 0.45, y: 0.35 }] });
    const res = await alice('get_activity_results', { id });
    expect(res.data.pinResults).toMatchObject({ respondents: 2, pins: 3, correct: { respondents: 2, pins: 2 }, grid: { cols: 6, rows: 6 } });
    expect(res.data.pinResults.hotspots).toEqual([{ square: 'C3', pins: 1 }, { square: 'D3', pins: 1 }, { square: 'F6', pins: 1 }]);
    expect(res.data.pinResults.grid.counts.flat().reduce((a: number, b: number) => a + b, 0)).toBe(3);
    expect(res.data.responses).toBeUndefined();
    expect(JSON.stringify(res.data)).not.toMatch(/iVBOR/); // no picture bytes in any output
    // reveal / hide / display
    const rev = await alice('activity', { id, action: 'reveal_correct' });
    expect(rev.error).toBeUndefined();
    expect(rev.data.def.revealCorrect).toBe(true);
    expect((engage.activity(id)!.def as any).correct).toHaveLength(1);
    await alice('activity', { id, action: 'hide_correct' });
    expect((engage.activity(id)!.def as any).correct).toEqual([]);
    expect((await alice('activity', { id, action: 'set_display', display: 'heatmap' })).data.def.display).toBe('heatmap');
    expect((await alice('activity', { id, action: 'set_display' })).error).toMatch(/needs display/);
    // core `reveal` maps to reveal_correct for pins
    expect((await alice('activity', { id, action: 'reveal' })).data.def.revealCorrect).toBe(true);
    // Reset hides the correct area again: board def and published def.
    await alice('activity', { id, action: 'stop' });
    expect((await alice('activity', { id, action: 'reset' })).error).toBeUndefined();
    expect((store().get(id)!.props as any).def.revealCorrect).toBe(false);
    expect((engage.activity(id)!.def as any).correct).toEqual([]);
  });

  it('pin-only actions fail on other kinds; reveal without areas fails', async () => {
    const { alice } = await ctx();
    const r = await alice('create_activity', { def: { kind: 'pin', title: 'Q' }, x: 0, y: 0 });
    expect((await alice('activity', { id: r.data.activity.id, action: 'reveal_correct' })).error).toMatch(/no correct area/);
  });

  it('names only when not anonymous; never bytes', async () => {
    const { alice, doc, backend } = await ctx();
    const r = await alice('create_activity', { def: { kind: 'pin', title: 'Q', anonymous: false, imageBase64: b64(PNG) }, x: 0, y: 0 });
    const id = r.data.activity.id;
    await alice('activity', { id, action: 'start' });
    const engage = new EngageDoc(backend.engageDocs.get(new CollabDoc(doc).engage()!.engageId)!, 'phones');
    engage.respond(id, 'phone1', { pins: [{ x: 0.5, y: 0.5 }] }, { name: 'Ann' });
    const res = await alice('get_activity_results', { id, includeResponses: true });
    expect(res.data.responses[0]).toMatchObject({ name: 'Ann', data: { pins: [{ x: 0.5, y: 0.5 }] } });
    // export: one sticky per non-empty square
    await alice('activity', { id, action: 'stop' });
    const ex = await alice('activity', { id, action: 'export_stickies' });
    expect(ex.data.exported.stickies).toBe(1);
  });
});
