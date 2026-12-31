// Integration test against the Blood Instant TLS listener (spec phase3-tls).
// Uses the unmodified @instantdb/core client over HTTPS and WSS with the
// `testdata/tls` fixture, plus a raw plaintext connection to the TLS port that
// must be dropped before any HTTP response (interest rule 4).
//
// Prelude constraints (Node 26, both reproducible, keep them in mind when
// touching this file): `window` MUST alias globalThis itself — Instant's core
// websocket transport silently never connects over wss otherwise. With that
// alias in place, Node's `https` module stalls forever after the TLS
// handshake (the request never leaves the process), so the /health probe
// below speaks HTTP/1.1 directly over a raw `tls.connect` instead.

// The self-signed dev fixture must be accepted by the client's TLS stack.
// Set before any import so every HTTP and WebSocket connection sees it.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const { init, id } = await import('@instantdb/core');
import 'fake-indexeddb/auto';
import net from 'node:net';
import tls from 'node:tls';

globalThis.window = globalThis;
try {
  Object.defineProperty(globalThis.navigator, 'onLine', {
    value: true,
    configurable: true,
  });
} catch {
  // Node 22 exposes navigator as a getter-only global; onLine may already exist.
}
if (typeof globalThis.addEventListener !== 'function') {
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
}

const port = process.env.SSL_PORT || '8889';
const appId = process.env.INSTANT_BLOOD_APP_ID || '11111111-1111-4111-8111-111111111111';
const apiURI = `https://127.0.0.1:${port}`;
const websocketURI = `wss://127.0.0.1:${port}/runtime/session`;

function waitFor(predicate, timeoutMs, label) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      try {
        const value = predicate();
        if (value) {
          resolve(value);
          return;
        }
      } catch (err) {
        reject(err);
        return;
      }
      if (Date.now() - started > timeoutMs) {
        reject(new Error(`timed out waiting for ${label}`));
        return;
      }
      setTimeout(tick, 25);
    };
    tick();
  });
}

// /health over the TLS listener, per interest rule 5 (ALPN http/1.1) and the
// shared routing table (R3). Raw `tls.connect` rather than the `https` module:
// see the prelude note — ClientRequest stalls under the required prelude, and
// a handcrafted HTTP/1.1 GET exercises the same server path.
function healthOverTls() {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({
      host: '127.0.0.1',
      port: Number(port),
      rejectUnauthorized: false,
      timeout: 8000,
    }, () => {
      socket.write('GET /health HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n');
    });
    let response = '';
    socket.on('data', (chunk) => {
      response += chunk.toString();
    });
    socket.on('close', () => {
      if (/HTTP\/1\.[01] 200/.test(response) && response.trimEnd().endsWith('ok')) resolve();
      else reject(new Error(`tls /health got ${JSON.stringify(response.slice(0, 120))}`));
    });
    socket.on('error', reject);
    socket.on('timeout', () => {
      socket.destroy(new Error('tls /health timed out'));
    });
  });
}

// Interest rule 4: the TLS listener runs the handshake before HTTP, and any
// handshake failure closes the connection with no HTTP response. A plaintext
// GET to the TLS port is exactly such a failure: the socket must close (maybe
// after a TLS alert) and must never answer with HTTP.
function plaintextGetMustBeDropped() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const socket = net.connect({ host: '127.0.0.1', port: Number(port) });
    let settled = false;
    const done = (err) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (err) reject(err);
      else resolve();
    };
    socket.setTimeout(12000); // the server's own handshake timeout is 10s
    socket.on('connect', () => {
      socket.write('GET /health HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n');
    });
    socket.on('data', (chunk) => chunks.push(chunk));
    socket.on('close', () => {
      const text = Buffer.concat(chunks).toString('latin1');
      if (/HTTP\/1\.[01] 200/.test(text)) {
        done(
          new Error(
            `plaintext GET to the TLS port got an HTTP response instead of being dropped: ${JSON.stringify(text.slice(0, 120))}`,
          ),
        );
        return;
      }
      done(null);
    });
    socket.on('error', () => done(null)); // reset or alert before close is fine
    socket.on('timeout', () =>
      done(new Error('plaintext GET to the TLS port neither closed nor errored within 12s')),
    );
  });
}

function subscribeGoals(db) {
  let latest = { isLoading: true, data: undefined, error: undefined };
  const unsub = db.subscribeQuery({ goals: {} }, (resp) => {
    latest = resp;
  });
  return {
    unsub,
    latest: () => latest,
  };
}

async function main() {
  await healthOverTls();

  const reader = init({ appId, apiURI, websocketURI, __extraDedupeKey: 'tls-reader' });
  const writer = init({ appId, apiURI, websocketURI, __extraDedupeKey: 'tls-writer' });

  const readerSub = subscribeGoals(reader);
  await waitFor(
    () => !readerSub.latest().isLoading && !readerSub.latest().error,
    8000,
    'reader query subscription over wss',
  );

  // 70 KB through every direction: the transaction frame up over the wss
  // session, the query response down over https, and the live update down
  // over wss. Well past the 64 KB bar and across multiple TLS records.
  const bigTitle = 'b'.repeat(70 * 1024);
  const bigId = id();
  await writer.transact(writer.tx.goals[bigId].update({ title: bigTitle }));

  const queried = await writer.queryOnce({ goals: {} });
  const written = (queried.data.goals || []).find((g) => g.id === bigId);
  if (!written || written.title !== bigTitle) {
    throw new Error(
      `queryOnce over https did not return the 70KB goal: ${JSON.stringify(queried.data).slice(0, 200)}`,
    );
  }

  await waitFor(() => {
    const goals = readerSub.latest().data?.goals || [];
    return goals.some((g) => g.id === bigId && g.title === bigTitle);
  }, 8000, 'live update over wss');

  await plaintextGetMustBeDropped();

  readerSub.unsub();
  reader.shutdown();
  writer.shutdown();
  console.log(
    'tls integration ok: /health over tls, 70kb write and fetch over wss, live update, plaintext dropped',
  );
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
