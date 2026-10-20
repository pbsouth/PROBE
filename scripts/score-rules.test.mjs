import assert from 'node:assert/strict';
import test from 'node:test';

// Run against the official Firestore emulator with this repository's rules:
// FIRESTORE_EMULATOR_HOST=127.0.0.1:8188 node --test scripts/score-rules.test.mjs
// The demo project and localhost guard make production writes impossible.
const host = process.env.FIRESTORE_EMULATOR_HOST;
if (!host || !/^(127\.0\.0\.1|localhost):\d+$/.test(host)) {
  throw new Error('Set FIRESTORE_EMULATOR_HOST to a localhost Firestore emulator.');
}
const project = 'demo-probe-score-rules';
const database = `projects/${project}/databases/(default)`;
const documents = `${database}/documents`;
const endpoint = `http://${host}/v1/${documents}`;
const aggregate = 'distributions/round-v1';
const alice = 'rules-alice';
const bob = 'rules-bob';

function token(uid) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode({
    iss: `https://securetoken.google.com/${project}`,
    aud: project,
    sub: uid,
    user_id: uid,
    iat: now,
    exp: now + 3600,
    auth_time: now,
    firebase: { sign_in_provider: 'anonymous', identities: {} },
  })}.`;
}

async function request(url, { uid, ...init } = {}) {
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(10_000),
    headers: {
      'Content-Type': 'application/json',
      ...(uid ? { Authorization: `Bearer ${token(uid)}` } : {}),
    },
  });
  return { status: response.status, body: await response.json() };
}

function fields(values) {
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key,
    typeof value === 'string' ? { stringValue: value }
      : Number.isInteger(value) ? { integerValue: String(value) }
        : { doubleValue: value },
  ]));
}

function receipt(id, score, uid = alice, extra = {}) {
  return {
    update: { name: `${documents}/roundReceipts/${id}`, fields: fields({ uid, score, ...extra }) },
    currentDocument: { exists: false },
  };
}

function increment(id, score, extra = {}) {
  const bucket = `s${score}`;
  const fieldPath = /^[A-Za-z_][A-Za-z_0-9]*$/.test(bucket) ? bucket : `\`${bucket}\``;
  return {
    update: { name: `${documents}/${aggregate}`, fields: fields({ lastRoundId: id, ...extra }) },
    updateMask: { fieldPaths: ['lastRoundId', ...Object.keys(extra)] },
    updateTransforms: [{ fieldPath, increment: { integerValue: '1' } }],
  };
}

const commit = (writes, uid = alice) => request(`${endpoint}:commit`, {
  uid, method: 'POST', body: JSON.stringify({ writes }),
});
const read = (path, uid) => request(`${endpoint}/${path}`, { uid });
const count = async (score) => Number((await read(aggregate)).body.fields?.[`s${score}`]?.integerValue ?? 0);
const allowed = (result) => assert.equal(result.status, 200, JSON.stringify(result.body));
const denied = (result) => assert.equal(result.status, 403, JSON.stringify(result.body));

test('score distribution security rules', async (t) => {
  const cleared = await fetch(`http://${host}/emulator/v1/${database}/documents`, { method: 'DELETE' });
  assert.equal(cleared.status, 200, 'Only a local emulator can be cleared.');

  await t.test('public can read a missing distribution; no fake data is required', async () => {
    assert.equal((await read(aggregate)).status, 404);
  });
  await t.test('unauthenticated players cannot submit a round', async () => {
    denied(await commit([receipt('anonymous', 123), increment('anonymous', 123)], null));
  });
  await t.test('a receipt and one score increment commit atomically from an empty database', async () => {
    allowed(await commit([receipt('first', 3456), increment('first', 3456)]));
    assert.equal(await count(3456), 1);
    allowed(await read('roundReceipts/first', alice));
  });
  await t.test('retry cannot count an existing receipt twice', async () => {
    const retried = await commit([receipt('first', 3456), increment('first', 3456)]);
    assert.ok([403, 409].includes(retried.status), JSON.stringify(retried.body));
    assert.equal(await count(3456), 1);
    assert.equal((await read('roundReceipts/first', alice)).body.fields.score.integerValue, '3456');
  });
  await t.test('a new player can increment an existing score', async () => {
    allowed(await commit([receipt('second', 3456, bob), increment('second', 3456)], bob));
    assert.equal(await count(3456), 2);
  });
  await t.test('zero and perfect scores are valid', async () => {
    for (const score of [0, 7000]) {
      const id = `edge-${score}`;
      allowed(await commit([receipt(id, score), increment(id, score)]));
      assert.equal(await count(score), 1);
    }
  });
  await t.test('simultaneous independent receipts do not lose increments', async () => {
    const results = await Promise.all(['parallel-a', 'parallel-b'].map((id) =>
      commit([receipt(id, 3456), increment(id, 3456)])));
    results.forEach(allowed);
    assert.equal(await count(3456), 4);
  });
  await t.test('receipt cannot claim another player', async () => {
    denied(await commit([receipt('wrong-owner', 300, bob), increment('wrong-owner', 300)]));
    assert.equal(await count(300), 0);
  });
  await t.test('scores must be integers from 0 through 7000', async () => {
    for (const score of [-1, 7001, 123.5]) {
      const id = `invalid-${String(score).replace('.', '-')}`;
      denied(await commit([receipt(id, score), increment(id, score)]));
    }
  });
  await t.test('extra receipt fields are rejected', async () => {
    denied(await commit([receipt('extra-receipt', 300, alice, { count: 99 }), increment('extra-receipt', 300)]));
    assert.equal(await count(300), 0);
  });
  await t.test('extra distribution fields are rejected', async () => {
    denied(await commit([receipt('extra-aggregate', 300), increment('extra-aggregate', 300, { total: 999 })]));
    assert.equal(await count(300), 0);
  });
  await t.test('receipt score must match the incremented bucket', async () => {
    denied(await commit([receipt('wrong-bucket', 300), increment('wrong-bucket', 301)]));
    assert.equal(await count(300), 0);
    assert.equal(await count(301), 0);
  });
  await t.test('receipt alone is rejected', async () => {
    denied(await commit([receipt('no-increment', 300)]));
  });
  await t.test('distribution increment alone is rejected', async () => {
    denied(await commit([increment('no-receipt', 300)]));
    assert.equal(await count(300), 0);
  });
  await t.test('an old receipt cannot authorize a new increment', async () => {
    denied(await commit([increment('first', 3456)]));
    assert.equal(await count(3456), 4);
  });
  await t.test('arbitrary distribution replacement is rejected', async () => {
    denied(await commit([{ update: { name: `${documents}/${aggregate}`, fields: fields({ lastRoundId: 'first', s3456: 100 }) } }]));
    assert.equal(await count(3456), 4);
  });
  await t.test('one receipt cannot authorize two bucket increments', async () => {
    const write = increment('two-buckets', 300);
    write.updateTransforms.push({ fieldPath: 's301', increment: { integerValue: '1' } });
    denied(await commit([receipt('two-buckets', 300), write]));
    assert.equal(await count(300), 0);
    assert.equal(await count(301), 0);
  });
  await t.test('two receipts cannot share one increment', async () => {
    denied(await commit([receipt('shared-a', 300), receipt('shared-b', 300), increment('shared-b', 300)]));
    assert.equal(await count(300), 0);
  });
  await t.test('receipts are immutable and cannot be deleted', async () => {
    denied(await commit([{ update: { name: `${documents}/roundReceipts/first`, fields: fields({ uid: alice, score: 100 }) } }]));
    denied(await commit([{ delete: `${documents}/roundReceipts/first` }]));
  });
  await t.test('distribution cannot be deleted', async () => {
    denied(await commit([{ delete: `${documents}/${aggregate}` }]));
    assert.equal(await count(3456), 4);
  });
  await t.test('receipts are private to their owner', async () => {
    denied(await read('roundReceipts/first'));
    denied(await read('roundReceipts/first', bob));
    allowed(await read('roundReceipts/first', alice));
  });
  await t.test('collection lists and unrelated paths remain closed', async () => {
    denied(await read('roundReceipts', alice));
    denied(await read('distributions'));
    denied(await read('distributions/other', alice));
    denied(await commit([{ update: { name: `${documents}/unrelated/doc`, fields: fields({ score: 123 }) } }]));
  });
});
