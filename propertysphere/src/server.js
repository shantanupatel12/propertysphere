const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const { randomBytes, randomUUID, timingSafeEqual } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { open, hash } = require('./db'); const { service, Fail } = require('./service');

function createApp(db = open()) {
  const s = service(db), sessions = new Map();
  const routes = [
    ['GET', /^units$/, () => s.units(), true],
    ['GET', /^search$/, (u, b, m, req, q) => {
      const n = k => { const v = Number(q.get(k)); if (q.get(k) === null || !Number.isFinite(v)) throw new Fail(400, `${k} must be a number`); return v; };
      return JSON.parse(execFileSync('python3', [path.join(__dirname, '../analytics/analytics.py')], { input: JSON.stringify({ lat: n('lat'), lon: n('lon'), radius: n('radius'), units: s.units() }), timeout: 5000 }));
    }, true],
    ['POST', /^inquiries$/, (u, b) => s.inquire(u, b)],
    ['GET', /^applications$/, u => s.applications(u)],
    ['POST', /^applications$/, (u, b) => s.apply(u, b)],
    ['POST', /^applications\/(\d+)\/decision$/, (u, b, id) => s.decide(u, id, b)],
    ['GET', /^leases$/, u => s.leases(u)],
    ['POST', /^leases$/, (u, b) => s.draft(u, b)],
    ['POST', /^leases\/(\d+)\/sign$/, (u, b, id) => s.sign(u, id)],
    ['POST', /^leases\/(\d+)\/activate$/, (u, b, id) => s.activate(u, id)],
    ['GET', /^dues$/, u => s.dues(u)],
    ['POST', /^payments$/, (u, b, id, req) => s.pay(u, b, req.headers['idempotency-key'])],
    ['GET', /^maintenance$/, u => s.tickets(u)],
    ['POST', /^maintenance$/, (u, b) => s.report(u, b)],
    ['POST', /^maintenance\/(\d+)\/status$/, (u, b, id) => s.advance(u, id, b)],
    ['GET', /^analytics$/, u => s.analytics(u)],
  ];
  return http.createServer(async (req, res) => {
    const rid = randomUUID(), url = new URL(req.url, 'http://x');
    const send = (code, data, type = 'application/json') => { res.writeHead(code, { 'content-type': type, 'x-request-id': rid }); res.end(type === 'application/json' ? JSON.stringify(data) : data); };
    try {
      if (url.pathname === '/') return send(200, fs.readFileSync(path.join(__dirname, '../public/index.html')), 'text/html; charset=utf-8');
      if (url.pathname === '/health') { db.prepare('SELECT 1').get(); return send(200, { status: 'ok' }); }
      const p = url.pathname.replace(/^\/api\/v1\//, '');
      let raw = ''; for await (const c of req) { raw += c; if (raw.length > 1e4) throw new Fail(413, 'Body too large'); }
      let b; try { b = raw ? JSON.parse(raw) : {}; } catch { throw new Fail(400, 'Body must be valid JSON'); }
      if (!b || typeof b !== 'object') throw new Fail(400, 'Body must be a JSON object');
      const token = (req.headers.authorization || '').replace('Bearer ', '');
      if (p === 'login' && req.method === 'POST') {
        const x = db.prepare('SELECT * FROM users WHERE email=?').get(String(b.email));
        if (!x || !timingSafeEqual(Buffer.from(x.pass), Buffer.from(hash(String(b.password))))) throw new Fail(401, 'Wrong email or password');
        const t = randomBytes(24).toString('hex'); sessions.set(t, { id: x.id, role: x.role, exp: Date.now() + 36e5 });
        return send(200, { token: t, role: x.role });
      }
      if (p === 'logout' && req.method === 'POST') { sessions.delete(token); return send(200, { ok: true }); }
      for (const [method, re, fn, open_] of routes) {
        const m = p.match(re); if (!m || method !== req.method) continue;
        const u = sessions.get(token);
        if (!open_ && !(u && u.exp > Date.now())) throw new Fail(401, 'Sign in required');
        return send(200, fn(u, b, Number(m[1]), req, url.searchParams));
      }
      throw new Fail(404, 'Not found');
    } catch (e) {
      let status = e.status, msg = e.message;
      if (!(e instanceof Fail)) {
        if (/OVERLAP/.test(msg)) [status, msg] = [409, 'Unit already has an active lease for these dates'];
        else if (/constraint/i.test(msg)) [status, msg] = [409, 'Duplicate or conflicting record'];
        else { console.error(rid, e); [status, msg] = [500, 'Internal error']; }
      }
      send(status, { error: msg, request_id: rid });
    }
  });
}
if (require.main === module) {
  const srv = createApp(open(process.env.DB_FILE || 'propertysphere.db'));
  srv.listen(process.env.PORT || 3000, () => console.log(`http://localhost:${srv.address().port}`));
  process.on('SIGTERM', () => srv.close());
}
module.exports = { createApp };
