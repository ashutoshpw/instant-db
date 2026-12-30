// Integration test against the Blood Instant core server using the unmodified
// @instantdb/core client. Instant's core package only fully boots when `window`
// exists, so this Node runner provides browser globals without changing the client.

import 'fake-indexeddb/auto';
import { init, id, lookup } from '@instantdb/core';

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

const port = process.env.INSTANT_BLOOD_PORT || '8888';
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

function assertTitles(result, expected, label) {
  const actual = (result.data.books || []).map((book) => book.title);
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `${label}: expected titles ${JSON.stringify(expected)}, got ${JSON.stringify(actual)} (pageInfo=${JSON.stringify(result.pageInfo)})`,
    );
  }
}

function assertPageInfo(result, expected, label) {
  const pageInfo = result.pageInfo?.books;
  if (!pageInfo) {
    throw new Error(`${label}: missing pageInfo.books: ${JSON.stringify(result.pageInfo)}`);
  }
  if (pageInfo.hasNextPage !== expected.hasNextPage) {
    throw new Error(
      `${label}: expected hasNextPage=${expected.hasNextPage}, got ${JSON.stringify(pageInfo)}`,
    );
  }
  if (pageInfo.hasPreviousPage !== expected.hasPreviousPage) {
    throw new Error(
      `${label}: expected hasPreviousPage=${expected.hasPreviousPage}, got ${JSON.stringify(pageInfo)}`,
    );
  }
  if (expected.startValue === null) {
    if (pageInfo.startCursor !== null) {
      throw new Error(`${label}: expected null startCursor, got ${JSON.stringify(pageInfo)}`);
    }
  } else {
    if (
      !Array.isArray(pageInfo.startCursor) ||
      pageInfo.startCursor.length !== 4 ||
      pageInfo.startCursor[2] !== expected.startValue
    ) {
      throw new Error(
        `${label}: expected 4-element startCursor for ${expected.startValue}, got ${JSON.stringify(pageInfo)}`,
      );
    }
  }
  if (expected.endValue === null) {
    if (pageInfo.endCursor !== null) {
      throw new Error(`${label}: expected null endCursor, got ${JSON.stringify(pageInfo)}`);
    }
  } else {
    if (
      !Array.isArray(pageInfo.endCursor) ||
      pageInfo.endCursor.length !== 4 ||
      pageInfo.endCursor[2] !== expected.endValue
    ) {
      throw new Error(
        `${label}: expected 4-element endCursor for ${expected.endValue}, got ${JSON.stringify(pageInfo)}`,
      );
    }
  }
}

async function testOffsetPagination(db) {
  const books = [
    { id: id(), title: 'Alpha' },
    { id: id(), title: 'Bravo' },
    { id: id(), title: 'Charlie' },
    { id: id(), title: 'Delta' },
    { id: id(), title: 'Echo' },
  ];
  await db.transact(books.map((book) => db.tx.books[book.id].update({ title: book.title })));

  // The unmodified client returns no rows for an offset query unless the
  // server includes page-info, so these offset assertions require page-info.
  const firstPage = await db.queryOnce({
    books: { $: { order: { title: 'asc' }, limit: 2 } },
  });
  assertTitles(firstPage, ['Alpha', 'Bravo'], 'first page');
  assertPageInfo(
    firstPage,
    { hasNextPage: true, hasPreviousPage: false, startValue: 'Alpha', endValue: 'Bravo' },
    'first page',
  );

  const secondPage = await db.queryOnce({
    books: { $: { order: { title: 'asc' }, limit: 2, offset: 2 } },
  });
  assertTitles(secondPage, ['Charlie', 'Delta'], 'offset page');
  assertPageInfo(
    secondPage,
    { hasNextPage: true, hasPreviousPage: true, startValue: 'Charlie', endValue: 'Delta' },
    'offset page',
  );

  const descending = await db.queryOnce({
    books: { $: { order: { title: 'desc' }, limit: 2, offset: 1 } },
  });
  assertTitles(descending, ['Delta', 'Charlie'], 'descending offset page');
  assertPageInfo(
    descending,
    { hasNextPage: true, hasPreviousPage: true, startValue: 'Delta', endValue: 'Charlie' },
    'descending offset page',
  );

  // All books are created in one transaction, so serverCreatedAt ties are
  // ordered by entity id. This exercises the id-attribute cursor branch.
  const byIdAsc = [...books].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const createdAtPage = await db.queryOnce({
    books: { $: { order: { serverCreatedAt: 'asc' }, limit: 2, offset: 1 } },
  });
  const createdAtExpected = byIdAsc.slice(1, 3);
  assertTitles(
    createdAtPage,
    createdAtExpected.map((book) => book.title),
    'serverCreatedAt offset page',
  );
  assertPageInfo(
    createdAtPage,
    {
      hasNextPage: true,
      hasPreviousPage: true,
      startValue: createdAtExpected[0].id,
      endValue: createdAtExpected[1].id,
    },
    'serverCreatedAt offset page',
  );

  const tail = await db.queryOnce({
    books: { $: { order: { title: 'asc' }, offset: 3 } },
  });
  assertTitles(tail, ['Delta', 'Echo'], 'offset without limit');
  assertPageInfo(
    tail,
    { hasNextPage: false, hasPreviousPage: true, startValue: 'Delta', endValue: 'Echo' },
    'offset without limit',
  );

  const pastEnd = await db.queryOnce({
    books: { $: { order: { title: 'asc' }, limit: 2, offset: 99 } },
  });
  assertTitles(pastEnd, [], 'offset past end');
  assertPageInfo(
    pastEnd,
    { hasNextPage: false, hasPreviousPage: true, startValue: null, endValue: null },
    'offset past end',
  );

  return { byIdAsc };
}

async function testCursorPagination(db, byIdAsc) {
  const page1 = await db.queryOnce({
    books: { $: { order: { title: 'asc' }, limit: 2 } },
  });
  assertTitles(page1, ['Alpha', 'Bravo'], 'cursor page 1');
  assertPageInfo(
    page1,
    { hasNextPage: true, hasPreviousPage: false, startValue: 'Alpha', endValue: 'Bravo' },
    'cursor page 1',
  );

  const page2 = await db.queryOnce({
    books: {
      $: {
        order: { title: 'asc' },
        limit: 2,
        after: page1.pageInfo.books.endCursor,
      },
    },
  });
  assertTitles(page2, ['Charlie', 'Delta'], 'cursor page 2');
  assertPageInfo(
    page2,
    { hasNextPage: true, hasPreviousPage: true, startValue: 'Charlie', endValue: 'Delta' },
    'cursor page 2',
  );

  const page3 = await db.queryOnce({
    books: {
      $: {
        order: { title: 'asc' },
        limit: 2,
        after: page2.pageInfo.books.endCursor,
      },
    },
  });
  assertTitles(page3, ['Echo'], 'cursor page 3');
  assertPageInfo(
    page3,
    { hasNextPage: false, hasPreviousPage: true, startValue: 'Echo', endValue: 'Echo' },
    'cursor page 3',
  );

  const backward = await db.queryOnce({
    books: {
      $: {
        order: { title: 'asc' },
        last: 2,
        before: page3.pageInfo.books.startCursor,
      },
    },
  });
  assertTitles(backward, ['Charlie', 'Delta'], 'cursor backward page');
  assertPageInfo(
    backward,
    { hasNextPage: true, hasPreviousPage: true, startValue: 'Charlie', endValue: 'Delta' },
    'cursor backward page',
  );

  const afterInclusive = await db.queryOnce({
    books: {
      $: {
        order: { title: 'asc' },
        limit: 2,
        after: page1.pageInfo.books.endCursor,
        afterInclusive: true,
      },
    },
  });
  assertTitles(afterInclusive, ['Bravo', 'Charlie'], 'cursor afterInclusive');
  assertPageInfo(
    afterInclusive,
    { hasNextPage: true, hasPreviousPage: true, startValue: 'Bravo', endValue: 'Charlie' },
    'cursor afterInclusive',
  );

  const beforeInclusive = await db.queryOnce({
    books: {
      $: {
        order: { title: 'asc' },
        last: 2,
        before: page2.pageInfo.books.startCursor,
        beforeInclusive: true,
      },
    },
  });
  assertTitles(beforeInclusive, ['Bravo', 'Charlie'], 'cursor beforeInclusive');
  assertPageInfo(
    beforeInclusive,
    { hasNextPage: true, hasPreviousPage: true, startValue: 'Bravo', endValue: 'Charlie' },
    'cursor beforeInclusive',
  );

  const descendingPage1 = await db.queryOnce({
    books: { $: { order: { title: 'desc' }, limit: 2 } },
  });
  assertTitles(descendingPage1, ['Echo', 'Delta'], 'cursor desc page 1');
  assertPageInfo(
    descendingPage1,
    { hasNextPage: true, hasPreviousPage: false, startValue: 'Echo', endValue: 'Delta' },
    'cursor desc page 1',
  );

  const descendingPage2 = await db.queryOnce({
    books: {
      $: {
        order: { title: 'desc' },
        limit: 2,
        after: descendingPage1.pageInfo.books.endCursor,
      },
    },
  });
  assertTitles(descendingPage2, ['Charlie', 'Bravo'], 'cursor desc page 2');
  assertPageInfo(
    descendingPage2,
    { hasNextPage: true, hasPreviousPage: true, startValue: 'Charlie', endValue: 'Bravo' },
    'cursor desc page 2',
  );

  const descendingBefore = await db.queryOnce({
    books: {
      $: {
        order: { title: 'desc' },
        last: 1,
        before: descendingPage2.pageInfo.books.startCursor,
      },
    },
  });
  assertTitles(descendingBefore, ['Delta'], 'cursor desc before last');
  assertPageInfo(
    descendingBefore,
    { hasNextPage: true, hasPreviousPage: true, startValue: 'Delta', endValue: 'Delta' },
    'cursor desc before last',
  );

  const createdAtPage = await db.queryOnce({
    books: { $: { order: { serverCreatedAt: 'asc' }, limit: 2, offset: 1 } },
  });
  const createdAtFirst = byIdAsc.slice(1, 3);
  assertTitles(
    createdAtPage,
    createdAtFirst.map((book) => book.title),
    'serverCreatedAt cursor page 1',
  );

  const createdAtNext = await db.queryOnce({
    books: {
      $: {
        order: { serverCreatedAt: 'asc' },
        limit: 2,
        after: createdAtPage.pageInfo.books.endCursor,
      },
    },
  });
  const createdAtSecond = byIdAsc.slice(3, 5);
  assertTitles(
    createdAtNext,
    createdAtSecond.map((book) => book.title),
    'serverCreatedAt cursor page 2',
  );
  assertPageInfo(
    createdAtNext,
    {
      hasNextPage: false,
      hasPreviousPage: true,
      startValue: createdAtSecond[0].id,
      endValue: createdAtSecond[1].id,
    },
    'serverCreatedAt cursor page 2',
  );
}

async function testLookupTransactions(writer) {
  await writer.transact(
    writer.tx.goals[lookup('slug', 'brand-new')].create({
      title: 'Lookup Create',
    }),
  );
  await writer.transact(
    writer.tx.goals[lookup('slug', 'missing-slug')].update({
      title: 'Lookup Upsert',
    }),
  );

  const queried = await writer.queryOnce({ goals: {} });
  const goals = queried.data.goals || [];

  const created = goals.find((goal) => goal.slug === 'brand-new');
  if (!created || created.title !== 'Lookup Create') {
    throw new Error(`lookup create did not persist: ${JSON.stringify(goals)}`);
  }
  if (typeof created.id !== 'string' || created.id.length !== 36 || created.id === 'brand-new') {
    throw new Error(`lookup create did not assign a UUID id: ${JSON.stringify(created)}`);
  }

  const upserted = goals.find((goal) => goal.slug === 'missing-slug');
  if (!upserted || upserted.title !== 'Lookup Upsert') {
    throw new Error(`lookup upsert did not persist: ${JSON.stringify(goals)}`);
  }
  if (typeof upserted.id !== 'string' || upserted.id.length !== 36 || upserted.id === 'missing-slug') {
    throw new Error(`lookup upsert did not assign a UUID id: ${JSON.stringify(upserted)}`);
  }
}

async function testDeepMergeTransactions(writer) {
  const mergeId = id();
  await writer.transact(
    writer.tx.goals[mergeId].update({
      title: 'Deep Merge',
      profile: {
        name: 'Ada',
        removeMe: 'old',
        nested: { keep: true, n: 1, drop: 'old' },
        tags: ['a'],
      },
    }),
  );
  await writer.transact(
    writer.tx.goals[mergeId].merge({
      profile: {
        name: 'Grace',
        removeMe: null,
        nested: { n: 2, added: 'x', drop: null },
        tags: ['b', 'c'],
        fresh: { keepNull: null },
      },
    }),
  );

  const queried = await writer.queryOnce({ goals: {} });
  const goal = (queried.data.goals || []).find((g) => g.id === mergeId);
  const profile = goal?.profile;
  if (!profile) {
    throw new Error(`deep merge did not persist: ${JSON.stringify(goal)}`);
  }
  if (profile.name !== 'Grace') {
    throw new Error(`deep merge did not overwrite nested key: ${JSON.stringify(profile)}`);
  }
  if (!profile.nested || profile.nested.keep !== true || profile.nested.n !== 2 || profile.nested.added !== 'x') {
    throw new Error(`deep merge did not recursively merge nested objects: ${JSON.stringify(profile)}`);
  }
  if (Object.prototype.hasOwnProperty.call(profile, 'removeMe') || Object.prototype.hasOwnProperty.call(profile.nested, 'drop')) {
    throw new Error(`deep merge did not delete null keys: ${JSON.stringify(profile)}`);
  }
  if (!profile.fresh || !Object.prototype.hasOwnProperty.call(profile.fresh, 'keepNull') || profile.fresh.keepNull !== null) {
    throw new Error(`deep merge did not preserve new object nested null key: ${JSON.stringify(profile)}`);
  }
  if (JSON.stringify(profile.tags) !== JSON.stringify(['b', 'c'])) {
    throw new Error(`deep merge did not replace array leaf: ${JSON.stringify(profile)}`);
  }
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

  const { byIdAsc } = await testOffsetPagination(writer);
  await testCursorPagination(writer, byIdAsc);
  await testLookupTransactions(writer);
  await testDeepMergeTransactions(writer);

  readerSub.unsub();
  reader.shutdown();
  writer.shutdown();
  console.log(
    'integration ok: connect, write, query, live update, offset pagination, cursor pagination, lookups, deep merge',
  );
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
