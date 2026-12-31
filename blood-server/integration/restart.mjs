// Restart-persistence integration test: writes a goal through the unmodified
// @instantdb/core client, fully stops the Blood server, starts a fresh server
// process against the same Postgres database, and verifies the goal survived.

import 'fake-indexeddb/auto';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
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

const servers = [];
const clients = [];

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

function spawnServer(port, label) {
  const env = {
    ...process.env,
    INSTANT_BLOOD_PORT: String(port),
    INSTANT_BLOOD_DB_URL: dbUrl,
  };
  delete env.INSTANT_BLOOD_IN_MEMORY;

  const child = spawn(serverBin, [], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const server = { label, child, logs: '', spawnError: undefined, stopped: false };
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

async function startServer(port, apiURI, label) {
  let lastError;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const server = spawnServer(port, label);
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

// Schema (attrs) ops are admin-only on non-admin WebSocket sessions since the
// CEL permission enforcement (phase3-cel-permissions.md, "WebSocket
// transactions": "Schema ops ... admin-only; non-admin -> permission denied").
// An unmodified @instantdb/core client would bootstrap a fresh app's schema by
// pushing add-attr steps with its first mutation, which the server now denies,
// so the fixture seeds the schema the way the admin SDK does: POST
// /admin/transact with an admin token. The app row and the admin token are
// seeded over psql exactly like the server's own test fixtures do (Blood only
// materializes an apps row on the first committed transaction, so a fresh app
// has no row yet). The plain clients then receive the seeded attrs in their
// init handshakes, keeping them schema-bootstrap free.
async function bootstrapAppSchema(appId, apiURI, dbUrl) {
  // SYSTEM_CREATOR, matching Storage.commit_plan's lazy app-row insert.
  const systemCreator = 'e1111111-1111-1111-1111-111111111ca7';
  const psql = (sql) =>
    execFileSync('psql', [dbUrl, '-v', 'ON_ERROR_STOP=1', '-q', '-c', sql], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  psql(`INSERT INTO apps(id, creator_id, title) VALUES ('${appId}', '${systemCreator}', 'Blood app') ON CONFLICT (id) DO NOTHING`);
  // Admin tokens are plain uuid rows in app_admin_tokens; created_at has a
  // DEFAULT NOW().
  const token = randomUUID();
  psql(`INSERT INTO app_admin_tokens(token, app_id) VALUES ('${token}', '${appId}') ON CONFLICT (token) DO NOTHING`);

  // Same attr shape @instantdb/core's createObjectAttr generates for
  // `tx.goals[id].update({title})` on a fresh app.
  const attr = (etype, label, extra) => ({
    id: randomUUID(),
    'forward-identity': [randomUUID(), etype, label],
    'value-type': 'blob',
    cardinality: 'one',
    'unique?': false,
    'index?': false,
    ...extra,
  });
  const steps = [
    ['add-attr', attr('goals', 'id', { 'unique?': true })],
    ['add-attr', attr('goals', 'title')],
  ];
  const res = await fetch(`${apiURI}/admin/transact`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'app-id': appId,
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ steps }),
  });
  const bodyText = await res.text();
  if (!res.ok) {
    throw new Error(`admin schema push failed (${res.status}): ${bodyText}`);
  }
  let txId;
  try {
    txId = JSON.parse(bodyText)['tx-id'];
  } catch {
    txId = undefined;
  }
  if (typeof txId !== 'number') {
    throw new Error(`admin schema push returned no tx-id: ${bodyText}`);
  }
}

async function main() {
  const port = Number(process.env.INSTANT_BLOOD_RESTART_PORT) || (await freePort());
  const appId = randomUUID();
  const apiURI = `http://127.0.0.1:${port}`;
  const websocketURI = `ws://127.0.0.1:${port}/runtime/session`;
  const goalId = id();
  const title = `persisted across restart ${appId}`;

  try {
    // Phase 1: write to a fresh server process, then terminate it completely.
    const server1 = await startServer(port, apiURI, 'server #1');
    await bootstrapAppSchema(appId, apiURI, dbUrl);
    const writer = openClient(appId, apiURI, websocketURI, 'restart-writer-1');
    const reader = openClient(appId, apiURI, websocketURI, 'restart-reader-1');
    try {
      const readerSub = subscribeGoals(reader);
      await waitFor(
        () => !readerSub.latest().isLoading && !readerSub.latest().error,
        8000,
        'initial reader query subscription',
      );

      await writer.db.transact(writer.db.tx.goals[goalId].update({ title }));

      const queried = await writer.db.queryOnce({ goals: {} });
      const written = (queried.data.goals || []).find((g) => g.id === goalId);
      if (!written || written.title !== title) {
        throw new Error(
          `queryOnce did not return the written goal: ${JSON.stringify(queried.data)}`,
        );
      }

      await waitFor(() => {
        const goals = readerSub.latest().data?.goals || [];
        return goals.some((g) => g.id === goalId && g.title === title);
      }, 8000, 'live update on the reader');
    } finally {
      closeClient(writer);
      closeClient(reader);
      await stopServer(server1);
    }

    // Phase 2: fresh server process, same database/port/app, brand-new client.
    const server2 = await startServer(port, apiURI, 'server #2');
    const verifier = openClient(appId, apiURI, websocketURI, 'restart-verifier-2');
    try {
      const verifierSub = subscribeGoals(verifier);
      await waitFor(
        () => !verifierSub.latest().isLoading && !verifierSub.latest().error,
        8000,
        'post-restart query subscription',
      );

      const queried = await verifier.db.queryOnce({ goals: {} });
      const persisted = (queried.data.goals || []).find((g) => g.id === goalId);
      if (!persisted || persisted.title !== title) {
        throw new Error(
          `goal did not survive server restart: expected ${goalId} title ${JSON.stringify(title)}, got ${JSON.stringify(queried.data)}`,
        );
      }

      await waitFor(() => {
        const goals = verifierSub.latest().data?.goals || [];
        return goals.some((g) => g.id === goalId && g.title === title);
      }, 8000, 'live subscription to see persisted goal after restart');
    } finally {
      closeClient(verifier);
      await stopServer(server2);
    }

    console.log(
      `restart integration ok: goal ${goalId} persisted across server restart (app ${appId}, port ${port})`,
    );
  } finally {
    for (const client of clients.slice().reverse()) closeClient(client);
    for (const server of servers.slice().reverse()) await stopServer(server);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(`restart integration failed: ${err?.stack || err}`);
    process.exit(1);
  });
