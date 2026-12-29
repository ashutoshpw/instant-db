// Sustained-load memory test for the Blood Instant core server.
//
// Runs a bounded working set through many transaction/query/subscription
// rounds against Postgres and samples the server's RSS/HWM plus its Postgres
// connection count. Fails on linear RSS growth after warmup or on leaked
// database connections.

import 'fake-indexeddb/auto';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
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
  'postgres://instant_blood:instant_blood@127.0.0.1:5433/instant_blood_p2_test?sslmode=disable';

const warmupRounds = Number(process.env.INSTANT_BLOOD_MEMORY_WARMUP || 8);
const measuredRounds = Number(process.env.INSTANT_BLOOD_MEMORY_ROUNDS || 32);
const goalsPerRound = Number(process.env.INSTANT_BLOOD_MEMORY_GOALS || 12);
const reportPath =
  process.env.INSTANT_BLOOD_MEMORY_REPORT || resolve(scriptDir, '..', 'memory-report.json');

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
      setTimeout(tick, 20);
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

function openClient(appId, apiURI, websocketURI, dedupeKey) {
  const db = init({
    appId,
    apiURI,
    websocketURI,
    __extraDedupeKey: dedupeKey,
  });
  const record = { db, unsubs: [], closed: false };
  clients.push(record);
  return record;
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

function spawnServer(port) {
  const env = {
    ...process.env,
    INSTANT_BLOOD_PORT: String(port),
    INSTANT_BLOOD_DB_URL: dbUrl,
  };
  delete env.INSTANT_BLOOD_IN_MEMORY;
  if (process.env.INSTANT_BLOOD_MEMORY_NO_PRELOAD !== '1') {
    env.BLOOD_RT_NOCACHE = env.BLOOD_RT_NOCACHE || '1';
    if (!env.LD_PRELOAD && existsSync('/usr/lib/x86_64-linux-gnu/libmimalloc.so.2')) {
      env.LD_PRELOAD = '/usr/lib/x86_64-linux-gnu/libmimalloc.so.2';
      env.MIMALLOC_PURGE_DELAY = env.MIMALLOC_PURGE_DELAY || '0';
    }
  }

  const child = spawn(serverBin, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  const server = { child, logs: '', spawnError: undefined, stopped: false };
  const collect = (chunk) => {
    server.logs += chunk.toString();
    if (server.logs.length > 20000) server.logs = server.logs.slice(-20000);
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
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true);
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
  if (server.spawnError || child.exitCode !== null || child.signalCode !== null) return;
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
      throw new Error(`server failed to spawn: ${server.spawnError.message}`);
    }
    if (server.child.exitCode !== null || server.child.signalCode !== null) {
      throw new Error(`server exited before becoming healthy\n${server.logs}`);
    }
    try {
      const res = await fetch(`${apiURI}/health`, { signal: AbortSignal.timeout(1000) });
      await res.text().catch(() => {});
      if (res.ok) return;
    } catch {
      // Not listening yet.
    }
    await delay(50);
  }
  throw new Error(`timed out waiting for /health at ${apiURI}\n${server.logs}`);
}

function readProcStatus(pid) {
  const text = execFileSync('cat', [`/proc/${pid}/status`], { encoding: 'utf8' });
  const out = {};
  for (const line of text.split('\n')) {
    const match = /^(VmRSS|VmHWM|RssAnon|VmData):\s+(\d+)\s+kB/.exec(line);
    if (match) out[match[1]] = Number(match[2]);
  }
  return out;
}

function postgresServerConnections() {
  const sql =
    "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND usename = current_user AND pid <> pg_backend_pid()";
  const value = execFileSync('psql', [dbUrl, '-Atc', sql], { encoding: 'utf8' }).trim();
  return Number(value);
}

function sample(pid, label, round) {
  const status = readProcStatus(pid);
  return {
    label,
    round,
    rss_kb: status.VmRSS || 0,
    hwm_kb: status.VmHWM || 0,
    rss_anon_kb: status.RssAnon || 0,
    vm_data_kb: status.VmData || 0,
    pg_connections: postgresServerConnections(),
    at: new Date().toISOString(),
  };
}

function linearSlopePerRound(samples) {
  const n = samples.length;
  if (n < 2) return 0;
  const meanX = samples.reduce((sum, s) => sum + s.round, 0) / n;
  const meanY = samples.reduce((sum, s) => sum + s.rss_kb, 0) / n;
  let num = 0;
  let den = 0;
  for (const s of samples) {
    num += (s.round - meanX) * (s.rss_kb - meanY);
    den += (s.round - meanX) ** 2;
  }
  return den === 0 ? 0 : num / den;
}

async function main() {
  const port = Number(process.env.INSTANT_BLOOD_MEMORY_PORT) || (await freePort());
  const appId = randomUUID();
  const apiURI = `http://127.0.0.1:${port}`;
  const websocketURI = `ws://127.0.0.1:${port}/runtime/session`;
  const goalIds = Array.from({ length: goalsPerRound }, () => id());
  const baselineConnections = postgresServerConnections();
  const samples = [];
  let server;

  try {
    server = spawnServer(port);
    await waitForHealth(server, apiURI);

    const writer = openClient(appId, apiURI, websocketURI, 'memory-writer');
    const reader = openClient(appId, apiURI, websocketURI, 'memory-reader');
    let latest = { isLoading: true, data: undefined, error: undefined };
    const unsub = reader.db.subscribeQuery({ goals: {} }, (resp) => {
      latest = resp;
    });
    reader.unsubs.push(unsub);

    await waitFor(
      () => !latest.isLoading && !latest.error,
      10000,
      'initial subscription',
    );

    samples.push(sample(server.child.pid, 'start', 0));

    const totalRounds = warmupRounds + measuredRounds;
    let writes = 0;
    for (let round = 1; round <= totalRounds; round += 1) {
      const chunks = goalIds.map((goalId, i) =>
        writer.db.tx.goals[goalId].update({ title: `round ${round} goal ${i}` }),
      );
      await writer.db.transact(chunks);
      writes += goalIds.length;

      const queried = await writer.db.queryOnce({ goals: {} });
      if ((queried.data.goals || []).length !== goalIds.length) {
        throw new Error(
          `expected ${goalIds.length} goals on round ${round}, got ${(queried.data.goals || []).length}`,
        );
      }

      await waitFor(() => {
        const goals = latest.data?.goals || [];
        return (
          goals.length === goalIds.length &&
          goals.some((goal) => goal.title === `round ${round} goal 0`)
        );
      }, 10000, `live update on round ${round}`);

      if (round === 1) {
        samples.push(sample(server.child.pid, 'warmup', round));
      } else if (round > warmupRounds) {
        samples.push(sample(server.child.pid, 'load', round - warmupRounds));
      }
    }

    closeClient(writer);
    closeClient(reader);
    await delay(250);
    samples.push(sample(server.child.pid, 'settled', measuredRounds));

    const loadSamples = samples.filter((s) => s.label === 'load');
    const baseline = loadSamples[0] || samples[0];
    const final = loadSamples[loadSamples.length - 1] || baseline;
    const slope = linearSlopePerRound(loadSamples);
    const growthKb = final.rss_kb - baseline.rss_kb;
    const settled = samples[samples.length - 1];
    const connectionsAfter = settled.pg_connections;
    const maxConnections = Math.max(...samples.map((s) => s.pg_connections));
    const expectedMaxConnections = baselineConnections + 1;

    const report = {
      app_id: appId,
      warmup_rounds: warmupRounds,
      measured_rounds: measuredRounds,
      goals_per_round: goalsPerRound,
      writes,
      baseline_connections: baselineConnections,
      samples,
      steady_state: {
        first_rss_kb: baseline.rss_kb,
        last_rss_kb: final.rss_kb,
        growth_kb: growthKb,
        slope_kb_per_round: Number(slope.toFixed(2)),
        peak_hwm_kb: Math.max(...samples.map((s) => s.hwm_kb)),
        max_pg_connections: maxConnections,
        settled_pg_connections: connectionsAfter,
      },
    };
    writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);

    const failures = [];
    const allowedGrowthKb = Math.max(12 * 1024, Math.round(baseline.rss_kb * 0.25));
    if (growthKb > allowedGrowthKb) {
      failures.push(
        `RSS grew ${(growthKb / 1024).toFixed(1)} MB over ${measuredRounds} rounds (allowed ${(allowedGrowthKb / 1024).toFixed(1)} MB)`,
      );
    }
    if (slope > 160) {
      failures.push(
        `RSS slope ${slope.toFixed(1)} KB/round exceeds 160 KB/round over ${measuredRounds} rounds`,
      );
    }
    if (maxConnections > expectedMaxConnections) {
      failures.push(
        `Postgres connections peaked at ${maxConnections}, expected at most ${expectedMaxConnections}`,
      );
    }
    if (connectionsAfter > baselineConnections + 1) {
      failures.push(
        `Postgres connections leaked: ${connectionsAfter} after load, baseline ${baselineConnections}`,
      );
    }
    if (failures.length > 0) {
      throw new Error(`${failures.join('; ')}\nreport: ${reportPath}`);
    }

    console.log(
      `memory ok: ${writes} updates across ${totalRounds} rounds, RSS ${baseline.rss_kb} -> ${final.rss_kb} KB ` +
        `(slope ${slope.toFixed(1)} KB/round), HWM ${report.steady_state.peak_hwm_kb} KB, ` +
        `pg connections max ${maxConnections} settled ${connectionsAfter}; report ${reportPath}`,
    );
  } finally {
    for (const client of clients.slice().reverse()) closeClient(client);
    for (const s of servers.slice().reverse()) await stopServer(s);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(`memory test failed: ${err?.stack || err}`);
    process.exit(1);
  });
