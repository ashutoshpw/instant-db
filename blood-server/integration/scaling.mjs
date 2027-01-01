// Two-process scaling integration (spec phase3-scaling, slice 2): spawns TWO
// instant-blood binaries on separate ports sharing one Postgres database with
// INSTANT_BLOOD_PG_NOTIFY_CHANNEL enabled, transacts on process A and proves
// process B's WebSocket client receives the committed data via the cross-process
// NOTIFY fan-out. Adds a sustained fan-out segment with RSS sampling (bounded
// memory, no leaked connections) and a disabled-channel control proving unset
// env keeps processes isolated (R1).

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

  closeClient(controlWriter);
  closeClient(controlReader);
  await stopServer(serverC);
  await stopServer(serverD);

  console.log(
    `scaling integration ok: cross-process refresh, ${STRESS_READERS}-reader fan-out bounded, disabled-channel control isolated`,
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
