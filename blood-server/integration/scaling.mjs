// Two-process scaling integration (spec phase3-scaling, slices 1-2): spawns TWO
// instant-blood binaries on separate ports sharing one Postgres database with
// INSTANT_BLOOD_PG_NOTIFY_CHANNEL enabled, transacts on process A and proves
// process B's WebSocket client receives the committed data via the cross-process
// NOTIFY fan-out. Adds a sustained fan-out segment with RSS sampling (bounded
// memory, no leaked connections), a rooms & presence segment proving joins,
// client broadcasts and disconnects cross servers through the NOTIFY tick, and
// disabled-channel controls proving unset env keeps processes isolated (R1).

import 'fake-indexeddb/auto';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { init, id } from '@instantdb/core';

globalThis.window = globalThis;
try {
  Object.defineProperty(globalThis.navigator, 'onLine', {
    value: true,
    configurable: true,
  });
} catch {
  // Node 22+ may expose navigator as a getter-only global.
}
if (typeof globalThis.addEventListener !== 'function') {
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
}

const scriptDir = dirname(fileURLToPath(import.meta.url));
const serverBin = process.env.INSTANT_BLOOD_BIN || resolve(scriptDir, '..', 'instant-blood');
const dbUrl =
  process.env.INSTANT_BLOOD_DB_URL ||
  'postgres://instant_blood:instant_blood@127.0.0.1:5433/instant_blood_test?sslmode=disable';

// Valid plain identifier per the spec ([A-Za-z_][A-Za-z0-9_$]*, <= 63 bytes).
const notifyChannel = `scaling_live_${randomUUID().replace(/-/g, '')}`;

const servers = [];
const clients = [];
const roomSockets = [];

const RSS_LIMIT_BYTES = 450 * 1024 * 1024;
const RSS_GROWTH_LIMIT_BYTES = 64 * 1024 * 1024;
const STRESS_READERS = 12;
const STRESS_ROUNDS = 8;

function delay(ms) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, ms));
}

function waitFor(predicate, timeoutMs, label) {
  return new Promise((resolveWait, reject) => {
    const started = Date.now();
    const tick = () => {
      try {
        const value = predicate();
        if (value) {
          resolveWait(value);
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

function freePort() {
  return new Promise((resolvePort, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close((err) => (err ? reject(err) : resolvePort(port)));
    });
  });
}

function rssBytes(pid) {
  // First field of /proc/<pid>/statm is resident pages (4 KiB each).
  const statm = readFileSync(`/proc/${pid}/statm`, 'utf8').trim().split(/\s+/);
  return Number(statm[0]) * 4096;
}

function fdCount(pid) {
  return readdirSync(`/proc/${pid}/fd`).length;
}

function trackClient(db) {
  const record = { db, unsubs: [], closed: false };
  clients.push(record);
  return record;
}

function openClient(appId, apiURI, websocketURI, dedupeKey) {
  const db = init({
    appId,
    apiURI,
    websocketURI,
    __extraDedupeKey: dedupeKey,
  });
  return trackClient(db);
}

function subscribeGoals(client) {
  let latest = { isLoading: true, data: undefined, error: undefined };
  const unsub = client.db.subscribeQuery({ goals: {} }, (resp) => {
    latest = resp;
  });
  client.unsubs.push(unsub);
  return {
    latest: () => latest,
  };
}

function closeClient(record) {
  if (!record || record.closed) return;
  record.closed = true;
  for (const unsub of record.unsubs.splice(0)) {
    try {
      unsub();
    } catch {
      // Ignore unsubscribe errors during teardown.
    }
  }
  try {
    record.db.shutdown();
  } catch {
    // Ignore shutdown errors during teardown.
  }
}

// Raw room sockets speak the server's JSON frame protocol directly
// (init -> join-room / set-presence / client-broadcast), which the query SDK
// does not expose. Frames follow protocol.blood: replies carry op values like
// `join-room-ok`; peer pushes arrive as `refresh-presence` / `server-broadcast`
// with the peers keyed by session id under `data`.
function openRoomSocket(wsURI, appId, label) {
  const ws = new WebSocket(wsURI);
  const record = {
    ws,
    label,
    appId,
    messages: [],
    nextEventId: 0,
    closed: false,
    openPromise: new Promise((resolveOpen, rejectOpen) => {
      ws.addEventListener('open', () => resolveOpen(), { once: true });
      ws.addEventListener('error', (event) => rejectOpen(new Error(`${label} socket error: ${event.message || 'unknown'}`)), { once: true });
    }),
  };
  ws.addEventListener('message', (event) => {
    try {
      record.messages.push(JSON.parse(String(event.data)));
    } catch {
      // Ignore non-JSON frames.
    }
  });
  roomSockets.push(record);
  return record;
}

function roomSend(record, payload) {
  const eventId = `${record.label}-${(record.nextEventId += 1)}`;
  record.ws.send(JSON.stringify({ ...payload, 'client-event-id': eventId }));
  return eventId;
}

function roomMessages(record, op) {
  return record.messages.filter((m) => m.op === op);
}

function roomHasPresenceNamed(record, name, fromIndex = 0) {
  return record.messages.slice(fromIndex).some(
    (m) =>
      m.op === 'refresh-presence' &&
      m.data &&
      Object.values(m.data).some((v) => v && v.data && v.data.name === name),
  );
}

function roomLacksPresenceNamed(record, name, fromIndex = 0) {
  return record.messages.slice(fromIndex).some(
    (m) =>
      m.op === 'refresh-presence' &&
      m.data &&
      !Object.values(m.data).some((v) => v && v.data && v.data.name === name),
  );
}

async function closeRoomSocket(record) {
  if (!record || record.closed) return;
  record.closed = true;
  try {
    record.ws.close();
  } catch {
    // Ignore close errors during teardown.
  }
}

function spawnServer(port, label, { channel } = {}) {
  const env = {
    ...process.env,
    INSTANT_BLOOD_PORT: String(port),
    INSTANT_BLOOD_DB_URL: dbUrl,
  };
  delete env.INSTANT_BLOOD_IN_MEMORY;
  delete env.INSTANT_BLOOD_TLS_CERT;
  delete env.INSTANT_BLOOD_TLS_KEY;
  if (channel) {
    env.INSTANT_BLOOD_PG_NOTIFY_CHANNEL = channel;
  } else {
    delete env.INSTANT_BLOOD_PG_NOTIFY_CHANNEL;
  }

  const child = spawn(serverBin, [], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const server = { label, child, port, logs: '', spawnError: undefined, stopped: false };
  const collect = (chunk) => {
    server.logs += chunk.toString();
    if (server.logs.length > 20000) {
      server.logs = server.logs.slice(-20000);
    }
  };
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  child.once('error', (err) => {
    server.spawnError = err;
  });
  servers.push(server);
  return server;
}

function waitForExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve(true);
  }
  return new Promise((resolveExit) => {
    const timer = setTimeout(() => {
      child.off('exit', onExit);
      resolveExit(false);
    }, timeoutMs);
    const onExit = () => {
      clearTimeout(timer);
      resolveExit(true);
    };
    child.once('exit', onExit);
  });
}

async function stopServer(server) {
  if (!server || server.stopped) return;
  server.stopped = true;
  const { child } = server;
  if (server.spawnError) return;
  if (child.exitCode !== null || child.signalCode !== null) return;

  child.kill('SIGTERM');
  const exited = await waitForExit(child, 3000);
  if (!exited) {
    child.kill('SIGKILL');
    await waitForExit(child, 3000);
  }
}

async function waitForHealth(server, apiURI, timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (server.spawnError) {
      throw new Error(`${server.label} failed to spawn: ${server.spawnError.message}`);
    }
    if (server.child.exitCode !== null || server.child.signalCode !== null) {
      throw new Error(
        `${server.label} exited before becoming healthy (code=${server.child.exitCode}, signal=${server.child.signalCode})\n${server.logs}`,
      );
    }
    try {
      const res = await fetch(`${apiURI}/health`, { signal: AbortSignal.timeout(1000) });
      if (res.ok) {
        await res.text().catch(() => {});
        return;
      }
      await res.text().catch(() => {});
    } catch {
      // Server may not be listening yet.
    }
    await delay(50);
  }
  throw new Error(`timed out waiting for ${server.label} /health at ${apiURI}\n${server.logs}`);
}

async function startServer(port, label, opts = {}) {
  const apiURI = `http://127.0.0.1:${port}`;
  let lastError;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const server = spawnServer(port, label, opts);
    try {
      await waitForHealth(server, apiURI);
      return server;
    } catch (err) {
      lastError = err;
      await stopServer(server);
      const retryable = /address already in use|EADDRINUSE|in use/i.test(server.logs);
      if (!retryable) break;
      await delay(100);
    }
  }
  throw lastError;
}

function goalsOf(sub) {
  return sub.latest().data?.goals || [];
}

async function main() {
  const appId = randomUUID();
  try {
    await runPhases(appId);
  } finally {
    for (const socket of roomSockets.slice().reverse()) await closeRoomSocket(socket);
    for (const client of clients.slice().reverse()) closeClient(client);
    for (const server of servers.slice().reverse()) await stopServer(server);
  }
}

async function runPhases(appId) {
  console.log(`scaling integration: app ${appId}, channel ${notifyChannel}`);

  // --- Phase 1: cross-process refresh through the notify channel (R2/R5) ---
  const portA = await freePort();
  const portB = await freePort();
  const serverA = await startServer(portA, 'server A (writer)', { channel: notifyChannel });
  const serverB = await startServer(portB, 'server B (reader)', { channel: notifyChannel });
  const uriA = `http://127.0.0.1:${portA}`;
  const uriB = `http://127.0.0.1:${portB}`;
  const wsA = `ws://127.0.0.1:${portA}/runtime/session`;
  const wsB = `ws://127.0.0.1:${portB}/runtime/session`;

  // Reader subscribes on B BEFORE A transacts: the refresh-ok must re-drive
  // B's query and deliver A's committed data.
  const reader = openClient(appId, uriB, wsB, 'scaling-reader-1');
  const readerSub = subscribeGoals(reader);
  await waitFor(
    () => !readerSub.latest().isLoading && !readerSub.latest().error,
    10000,
    'reader query subscription on server B',
  );

  const writer = openClient(appId, uriA, wsA, 'scaling-writer-1');
  const goalId = id();
  const title = `cross-process ${appId}`;
  await writer.db.transact(writer.db.tx.goals[goalId].update({ title }));

  // The writer's own server must of course see the commit.
  const written = await writer.db.queryOnce({ goals: {} });
  if (!(written.data.goals || []).some((g) => g.id === goalId && g.title === title)) {
    throw new Error(`writer queryOnce missing the goal: ${JSON.stringify(written.data)}`);
  }

  await waitFor(
    () => goalsOf(readerSub).some((g) => g.id === goalId && g.title === title),
    10000,
    'cross-process refresh delivering the committed goal to server B',
  );
  console.log('phase 1 ok: transact on A reached B via the notify channel');

  // --- Phase 2: sustained fan-out + RSS sampling (bounded memory, no leaks) ---
  const stressReaders = [];
  for (let i = 0; i < STRESS_READERS; i += 1) {
    const client = openClient(appId, uriB, wsB, `scaling-stress-reader-${i}`);
    stressReaders.push({ client, sub: subscribeGoals(client) });
  }
  await waitFor(
    () => stressReaders.every((r) => !r.sub.latest().isLoading && !r.sub.latest().error),
    10000,
    'stress readers subscribed on server B',
  );

  const fdBefore = fdCount(serverB.child.pid);
  const rssSamples = [];
  let lastGoalId;
  for (let round = 1; round <= STRESS_ROUNDS; round += 1) {
    lastGoalId = id();
    const roundTitle = `stress-${round}`;
    await writer.db.transact(writer.db.tx.goals[lastGoalId].update({ title: roundTitle }));
    await waitFor(
      () => goalsOf(readerSub).some((g) => g.id === lastGoalId),
      10000,
      `round ${round} goal on the main reader`,
    );
    const rssA = rssBytes(serverA.child.pid);
    const rssB = rssBytes(serverB.child.pid);
    rssSamples.push(rssA + rssB);
    console.log(`round ${round}/${STRESS_ROUNDS}: rss A=${Math.round(rssA / 1048576)}MB B=${Math.round(rssB / 1048576)}MB`);
  }

  await waitFor(
    () => stressReaders.every((r) => goalsOf(r.sub).some((g) => g.id === lastGoalId)),
    12000,
    'final stress goal on every stress reader',
  );

  const rssMax = Math.max(...rssSamples);
  const rssGrowth = rssSamples[rssSamples.length - 1] - rssSamples[0];
  if (rssMax > RSS_LIMIT_BYTES) {
    throw new Error(`rss unbounded: peaked at ${Math.round(rssMax / 1048576)}MB (limit ${Math.round(RSS_LIMIT_BYTES / 1048576)}MB)`);
  }
  if (rssGrowth > RSS_GROWTH_LIMIT_BYTES) {
    throw new Error(
      `rss grew ${Math.round(rssGrowth / 1048576)}MB across ${STRESS_ROUNDS} rounds (limit ${Math.round(RSS_GROWTH_LIMIT_BYTES / 1048576)}MB)`,
    );
  }

  for (const record of stressReaders) closeClient(record.client);
  await delay(2000);
  const fdAfter = fdCount(serverB.child.pid);
  if (fdAfter > fdBefore + 8) {
    throw new Error(`connection leak: server B held ${fdAfter} fds after teardown (baseline ${fdBefore})`);
  }
  console.log(
    `phase 2 ok: ${STRESS_READERS} readers + ${STRESS_ROUNDS} rounds; rss peak ${Math.round(rssMax / 1048576)}MB, growth ${Math.round(rssGrowth / 1048576)}MB, fds ${fdBefore}->${fdAfter}`,
  );

  // --- Phase 2.5: cross-process rooms & presence fan-out (slice 2) ---
  // Two raw sockets on DIFFERENT servers join the same room id under the same
  // app: joins, presence and client broadcasts must cross servers via the
  // NOTIFY tick, and a socket close must remove the member on the peer.
  const roomId = `lobby-${appId.slice(0, 8)}`;
  const roomA = openRoomSocket(wsA, appId, 'room-a');
  const roomB = openRoomSocket(wsB, appId, 'room-b');
  await Promise.all([roomA.openPromise, roomB.openPromise]);
  roomSend(roomA, { op: 'init', 'app-id': appId });
  roomSend(roomB, { op: 'init', 'app-id': appId });
  await waitFor(
    () =>
      roomMessages(roomA, 'init-ok').length > 0 && roomMessages(roomB, 'init-ok').length > 0,
    10000,
    'room sockets inited on servers A and B',
  );

  roomSend(roomA, { op: 'join-room', 'room-id': roomId, data: { name: 'a' } });
  await waitFor(() => roomMessages(roomA, 'join-room-ok').length > 0, 10000, 'room-a join ok');

  roomSend(roomB, { op: 'join-room', 'room-id': roomId, data: { name: 'b' } });
  await waitFor(() => roomMessages(roomB, 'join-room-ok').length > 0, 10000, 'room-b join ok');

  // Each server must learn the peer's join through the NOTIFY tick and push a
  // refreshed presence map to its local member.
  await waitFor(
    () => roomHasPresenceNamed(roomA, 'b'),
    10000,
    'room-a seeing the cross-server join of b',
  );
  await waitFor(
    () => roomHasPresenceNamed(roomB, 'a'),
    10000,
    'room-b seeing the cross-server join of a',
  );

  // client-broadcast on A crosses to B as a server-broadcast.
  roomSend(roomA, { op: 'client-broadcast', 'room-id': roomId, topic: 'ping', data: { n: 1 } });
  await waitFor(
    () => roomMessages(roomA, 'client-broadcast-ok').length > 0,
    10000,
    'client-broadcast ok on A',
  );
  await waitFor(
    () => roomMessages(roomB, 'server-broadcast').some((m) => m.topic === 'ping'),
    10000,
    'server-broadcast crossing to B with the topic',
  );

  // Closing room-a disconnects its session: B must apply the disconnect
  // envelope and push room-b a refreshed map without member a.
  const beforeClose = roomB.messages.length;
  await closeRoomSocket(roomA);
  await waitFor(
    () => roomLacksPresenceNamed(roomB, 'a', beforeClose),
    10000,
    'room-b refreshed map without the disconnected member a',
  );
  await closeRoomSocket(roomB);
  console.log('phase 2.5 ok: rooms join/broadcast/disconnect crossed servers via the notify tick');

  closeClient(writer);
  closeClient(reader);
  await stopServer(serverA);
  await stopServer(serverB);

  // --- Phase 3: disabled-channel control (R1): unset env = no cross-process ---
  const portC = await freePort();
  const portD = await freePort();
  const serverC = await startServer(portC, 'control writer');
  const serverD = await startServer(portD, 'control reader');
  const uriC = `http://127.0.0.1:${portC}`;
  const uriD = `http://127.0.0.1:${portD}`;
  const controlApp = randomUUID();
  const controlReader = openClient(controlApp, uriD, `ws://127.0.0.1:${portD}/runtime/session`, 'scaling-control-reader');
  const controlSub = subscribeGoals(controlReader);
  await waitFor(
    () => !controlSub.latest().isLoading && !controlSub.latest().error,
    10000,
    'control reader query subscription',
  );

  const controlWriter = openClient(controlApp, uriC, `ws://127.0.0.1:${portC}/runtime/session`, 'scaling-control-writer');
  const controlGoalId = id();
  await controlWriter.db.transact(
    controlWriter.db.tx.goals[controlGoalId].update({ title: 'must not cross' }),
  );
  await controlWriter.db.queryOnce({ goals: {} });
  await delay(2000);
  if (goalsOf(controlSub).some((g) => g.id === controlGoalId)) {
    throw new Error('disabled-channel control failed: goal crossed processes without the notify channel');
  }
  console.log('phase 3 ok: unset channel keeps processes isolated (no cross-process refresh)');

  // --- Phase 3b: disabled-channel rooms control (R1) ---
  // Same room id on both control servers with no channel: each join stays
  // local (join-ok from its own server only, no peer refresh frames), and a
  // client-broadcast must never arrive on the peer as a server-broadcast.
  const controlRoomId = `control-${controlApp.slice(0, 8)}`;
  const controlRoomA = openRoomSocket(`ws://127.0.0.1:${portC}/runtime/session`, controlApp, 'control-room-a');
  const controlRoomB = openRoomSocket(`ws://127.0.0.1:${portD}/runtime/session`, controlApp, 'control-room-b');
  await Promise.all([controlRoomA.openPromise, controlRoomB.openPromise]);
  roomSend(controlRoomA, { op: 'init', 'app-id': controlApp });
  roomSend(controlRoomB, { op: 'init', 'app-id': controlApp });
  await waitFor(
    () =>
      roomMessages(controlRoomA, 'init-ok').length > 0 &&
      roomMessages(controlRoomB, 'init-ok').length > 0,
    10000,
    'control room sockets inited',
  );

  roomSend(controlRoomA, { op: 'join-room', 'room-id': controlRoomId, data: { name: 'a' } });
  roomSend(controlRoomB, { op: 'join-room', 'room-id': controlRoomId, data: { name: 'b' } });
  await waitFor(
    () =>
      roomMessages(controlRoomA, 'join-room-ok').length > 0 &&
      roomMessages(controlRoomB, 'join-room-ok').length > 0,
    10000,
    'control room joins ok',
  );
  await delay(2000);
  for (const record of [controlRoomA, controlRoomB]) {
    const peerRefreshes = roomMessages(record, 'refresh-presence');
    if (peerRefreshes.length > 0) {
      // Even a locally fanned refresh must never show more than the single
      // local member; anything wider means state crossed processes.
      for (const frame of peerRefreshes) {
        const memberCount = frame.data ? Object.keys(frame.data).length : 0;
        if (memberCount > 1) {
          throw new Error(
            `disabled-channel rooms control failed: ${record.label} saw a ${memberCount}-member presence map without the notify channel`,
          );
        }
      }
    }
  }

  roomSend(controlRoomA, {
    op: 'client-broadcast',
    'room-id': controlRoomId,
    topic: 'ping',
    data: { n: 1 },
  });
  await waitFor(
    () => roomMessages(controlRoomA, 'client-broadcast-ok').length > 0,
    10000,
    'control client-broadcast ok on its own server',
  );
  await delay(2000);
  if (roomMessages(controlRoomB, 'server-broadcast').length > 0) {
    throw new Error('disabled-channel rooms control failed: server-broadcast crossed processes without the notify channel');
  }
  console.log('phase 3b ok: unset channel keeps room presence and broadcasts isolated');

  await closeRoomSocket(controlRoomA);
  await closeRoomSocket(controlRoomB);

  closeClient(controlWriter);
  closeClient(controlReader);
  await stopServer(serverC);
  await stopServer(serverD);

  console.log(
    `scaling integration ok: cross-process refresh, ${STRESS_READERS}-reader fan-out bounded, rooms fan-out crossed servers, disabled-channel control isolated`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(`scaling integration failed: ${err?.stack || err}`);
    for (const server of servers) {
      if (!server.stopped && !server.spawnError && server.child.exitCode === null) {
        console.error(`${server.label} logs:\n${server.logs}`);
      }
    }
    process.exit(1);
  });
