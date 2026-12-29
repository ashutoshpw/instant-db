// Integration test against the Blood Instant core server using the unmodified
// @instantdb/core client. Instant's core package only fully boots when `window`
// exists, so this Node runner provides browser globals without changing the client.

import 'fake-indexeddb/auto';
import { init, id } from '@instantdb/core';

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

const port = process.env.INSTANT_BLOOD_PORT || '8899';
const appId = process.env.INSTANT_BLOOD_APP_ID || '11111111-1111-4111-8111-111111111111';
const apiURI = `http://127.0.0.1:${port}`;
const websocketURI = `ws://127.0.0.1:${port}/runtime/session`;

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
  const health = await fetch(`${apiURI}/health`);
  if (!health.ok) {
    throw new Error(`health check failed: ${health.status}`);
  }

  const reader = init({
    appId,
    apiURI,
    websocketURI,
    __extraDedupeKey: 'reader',
  });
  const writer = init({
    appId,
    apiURI,
    websocketURI,
    __extraDedupeKey: 'writer',
  });

  const readerSub = subscribeGoals(reader);
  await waitFor(
    () => !readerSub.latest().isLoading && !readerSub.latest().error,
    8000,
    'reader query subscription',
  );

  const goalId = id();
  await writer.transact(writer.tx.goals[goalId].update({ title: 'from writer' }));

  const queried = await writer.queryOnce({ goals: {} });
  const written = (queried.data.goals || []).find((g) => g.id === goalId);
  if (!written || written.title !== 'from writer') {
    throw new Error(`queryOnce did not return the written goal: ${JSON.stringify(queried.data)}`);
  }

  await waitFor(() => {
    const goals = readerSub.latest().data?.goals || [];
    return goals.some((g) => g.id === goalId && g.title === 'from writer');
  }, 8000, 'live update on the reader');

  readerSub.unsub();
  reader.shutdown();
  writer.shutdown();
  console.log('integration ok: connect, write, query, live update');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
