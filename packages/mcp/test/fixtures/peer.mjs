// A stand-in "browser" peer in its own process (y-webrtc allows one provider per room per process).
// argv: signalingUrl boardId. Prints the sticky texts as JSON on every change.
import * as Y from 'yjs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { WebrtcProvider } = await import('y-webrtc');
const [signal, board, roomName, mode] = process.argv.slice(2);
const doc = new Y.Doc();
const records = doc.getMap('records');
const m = new Y.Map();
for (const [k, v] of Object.entries({ type: 'sticky', parentId: 'page:main', index: 'a0', x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { w: 200, h: 200, color: 'yellow', size: 'm', align: 'middle', text: 'from the browser' } })) m.set(k, v);
if (mode !== 'empty') records.set('shape:browser0000000001', m);
new WebrtcProvider(roomName, doc, { password: board, signaling: [signal], peerOpts: { wrtc: require('@roamhq/wrtc') } });
const dump = () => process.stdout.write(JSON.stringify([...records.values()].map((r) => r.get('props')?.text)) + '\n');
doc.on('update', dump);
dump();
