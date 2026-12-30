const test = require('node:test'), assert = require('node:assert');
const { createApp } = require('../src/server');

test('rental lifecycle, authorization and failure paths', async t => {
  const srv = createApp(); await new Promise(r => srv.listen(0, r)); t.after(() => srv.close());
  const base = `http://localhost:${srv.address().port}/api/v1/`;
  const call = async (p, token, body, h = {}) => { const r = await fetch(base + p, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${token}`, ...h }, body: typeof body === 'string' ? body : body && JSON.stringify(body) }); return [r.status, await r.json()]; };
  const login = async r => (await call('login', '', { email: `${r}@demo.test`, password: 'demo123' }))[1].token;
  const [ten, pro, own, other, fac] = await Promise.all(['tenant', 'prospect', 'owner', 'owner2', 'facility'].map(login));
  const is = async (code, ...a) => { const [s, d] = await call(...a); assert.strictEqual(s, code, `${a[0]} ${JSON.stringify(d)}`); return d; };
  const year = new Date().getUTCFullYear();
  const term = { start: `${year - 1}-01-31`, end: `${year + 1}-01-30` };

  await is(401, 'leases', 'bad');
  await is(400, 'applications', ten, '{oops');
  await is(400, 'applications', ten, { unit_id: 'x' });
  const a1 = (await is(200, 'applications', ten, { unit_id: 1 })).id;
  await is(409, 'applications', ten, { unit_id: 1 });
  const a2 = (await is(200, 'applications', pro, { unit_id: 1 })).id;
  await is(409, 'leases', own, { application_id: a1, ...term });
  await is(403, `applications/${a1}/decision`, other, { status: 'approved' });
  for (const a of [a1, a2]) await is(200, `applications/${a}/decision`, own, { status: 'approved' });
  await is(400, 'leases', own, { application_id: a1, start: `${year}-02-30`, end: term.end });
  const l1 = (await is(200, 'leases', own, { application_id: a1, ...term })).id;
  const l2 = (await is(200, 'leases', own, { application_id: a2, ...term })).id;
  assert.strictEqual((await is(200, 'units', ten))[0].state, 'available', 'draft is not a tenancy');
  await is(409, `leases/${l1}/activate`, own, {});
  await is(403, `leases/${l1}/sign`, pro, {});
  await is(200, `leases/${l1}/sign`, ten, {});
  await is(200, `leases/${l2}/sign`, pro, {});
  await is(200, `leases/${l1}/activate`, own, {});
  assert.ok((await is(200, `leases/${l1}/activate`, own, {})).replayed);
  await is(409, `leases/${l2}/activate`, own, {});
  assert.strictEqual((await is(200, 'leases', other)).length, 0, 'other owner sees nothing');

  const dues = await is(200, 'dues', ten);
  assert.strictEqual(dues.length, 24);
  assert.ok(dues[1].due_on.startsWith(`${year - 1}-02-2`), 'month end is clamped');
  const pay = { due_id: dues[0].id, amount: dues[0].amount }, key = { 'idempotency-key': 'key-00000001' };
  await is(400, 'payments', ten, pay);
  await is(403, 'payments', pro, pay, key);
  await is(400, 'payments', ten, { ...pay, amount: 1 }, key);
  await is(200, 'payments', ten, pay, key);
  assert.ok((await is(200, 'payments', ten, pay, key)).replayed);
  await is(409, 'payments', ten, pay, { 'idempotency-key': 'key-00000002' });

  await is(403, 'maintenance', pro, { unit_id: 1, issue: 'leak' });
  const m = (await is(200, 'maintenance', ten, { unit_id: 1, issue: 'leak' })).id;
  await is(409, `maintenance/${m}/status`, fac, { status: 'done' });
  await is(200, `maintenance/${m}/status`, fac, { status: 'assigned' });
  await is(200, `maintenance/${m}/status`, fac, { status: 'done', cost: 500 });
  const stats = await is(200, 'analytics', own);
  assert.strictEqual(stats.occupancy_pct, 50);
  assert.strictEqual(stats.maintenance_cost, 500);
  assert.ok(stats.arrears > 0);
  const near = await is(200, 'search?lat=23.26&lon=77.41&radius=20', '');
  assert.deepStrictEqual(near.map(x => x.id), [1]);
  await is(400, 'search?lat=abc&lon=1&radius=2', '');
});
