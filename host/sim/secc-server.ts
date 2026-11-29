// TCP charger simulator. The EV side (on QNX, or a test) connects, sends one
// V2GTP frame per session attempt, and gets the session result back:
//   request  {"type":"session","ev":Ev,"plan":Plan}
//   response {"type":"result","result":SessionResult} | {"type":"error","error":string}
// Run: node host/sim/secc-server.ts --fault F01 [--port 15118] [--host 0.0.0.0]

import { createServer, type Server, type Socket } from 'node:net';
import { pathToFileURL } from 'node:url';
import { simulateSession, type ChargerModel, type Ev, type Plan } from './charger.ts';
import { encodeJson, FrameDecoder, PAYLOAD_REPLUG_JSON } from './v2gtp.ts';

export function startSeccServer(model: ChargerModel, port: number, host = '127.0.0.1'): Promise<Server> {
  const server = createServer((sock: Socket) => {
    const dec = new FrameDecoder();
    const fail = (error: string) => {
      sock.end(encodeJson({ type: 'error', error }));
    };
    sock.on('data', (chunk: Buffer) => {
      let frames;
      try {
        frames = dec.push(chunk);
      } catch (e) {
        fail((e as Error).message);
        return;
      }
      for (const f of frames) {
        if (f.payloadType !== PAYLOAD_REPLUG_JSON) {
          fail(`unsupported payload type 0x${f.payloadType.toString(16)}`);
          return;
        }
        let req: { type?: string; ev?: Ev; plan?: Plan };
        try {
          req = JSON.parse(f.payload.toString('utf8'));
        } catch {
          fail('body is not JSON');
          return;
        }
        if (req.type !== 'session' || !req.ev || !req.plan) {
          fail('expected {"type":"session","ev":...,"plan":...}');
          return;
        }
        sock.write(encodeJson({ type: 'result', result: simulateSession(model, req.ev, req.plan) }));
      }
    });
    sock.on('error', () => sock.destroy());
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve(server));
  });
}

// pathToFileURL, not a template string: the repo path contains spaces, which the URL encodes.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { CASES } = await import('../score/corpus.ts');
  const arg = (k: string, d: string) => {
    const i = process.argv.indexOf(k);
    return i > 0 && process.argv[i + 1] ? process.argv[i + 1]! : d;
  };
  const id = arg('--fault', 'F01');
  const c = CASES.find((x) => x.id === id);
  if (!c) {
    console.error(`unknown fault ${id}; known: ${CASES.map((x) => x.id).join(' ')}`);
    process.exit(2);
  }
  const port = Number(arg('--port', '15118'));
  const host = arg('--host', '127.0.0.1');
  await startSeccServer(c.charger, port, host);
  console.log(`charger ${c.charger.evseId} (${c.id}: ${c.title}) listening on ${host}:${port}`);
}
