const { execFileSync } = require('node:child_process');
const path = require('node:path');
class Fail extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const need = (c, status, msg) => { if (!c) throw new Fail(status, msg); };
const int = (v, n) => { need(Number.isInteger(v) && v > 0, 400, `${n} must be a positive integer`); return v; };
const date = (v, n) => { need(/^\d{4}-\d\d-\d\d$/.test(v) && !isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v), 400, `${n} must be a real YYYY-MM-DD date`); return v; };
const text = (v, n) => { need(typeof v === 'string' && v.trim() && v.length <= 300, 400, `${n} is required (max 300 characters)`); return v.trim(); };

function service(db) {
  const one = (q, ...a) => db.prepare(q).get(...a), all = (q, ...a) => db.prepare(q).all(...a), run = (q, ...a) => db.prepare(q).run(...a);
  const tx = fn => { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  const log = (u, a) => run('INSERT INTO audit(user_id,action) VALUES(?,?)', u.id, a);
  const unit = id => { const x = one('SELECT * FROM units WHERE id=?', int(id, 'unit_id')); need(x, 404, 'Unit not found'); return x; };
  const manages = (u, x) => u.role === 'admin' || (u.role === 'owner' && x.owner_id === u.id) || (u.role === 'broker' && x.broker_id === u.id);
  const managed = (u, unitId) => { const x = unit(unitId); need(manages(u, x), 403, 'You do not manage this unit'); return x; };
  const lease = id => { const l = one('SELECT * FROM leases WHERE id=?', int(id, 'lease id')); need(l, 404, 'Lease not found'); return l; };
  const mine = (u, rows) => rows.filter(r => r.tenant_id === u.id || manages(u, unit(r.unit_id)));
  const tenantOnly = u => need(['tenant', 'prospect'].includes(u.role), 403, 'Only tenants can do this');

  const s = {
    units: () => all("SELECT u.id,title,city,lat,lon,rent,CASE WHEN EXISTS(SELECT 1 FROM leases l WHERE l.unit_id=u.id AND l.status='active' AND date('now') BETWEEN start AND end) THEN 'occupied' ELSE 'available' END state FROM units u"),
    inquire(u, b) { tenantOnly(u); unit(b.unit_id); return { id: Number(run('INSERT INTO inquiries(unit_id,user_id,message,visit_on) VALUES(?,?,?,?)', b.unit_id, u.id, text(b.message, 'message'), b.visit_on ? date(b.visit_on, 'visit_on') : null).lastInsertRowid) }; },
    apply(u, b) { tenantOnly(u); unit(b.unit_id); return { id: Number(run('INSERT INTO applications(unit_id,tenant_id) VALUES(?,?)', b.unit_id, u.id).lastInsertRowid) }; },
    applications: u => mine(u, all('SELECT * FROM applications')),
    decide(u, id, b) {
      const a = one('SELECT * FROM applications WHERE id=?', id); need(a, 404, 'Application not found'); managed(u, a.unit_id);
      need(['approved', 'rejected'].includes(b.status), 400, 'status must be approved or rejected');
      need(a.status === 'submitted', 409, 'Application already decided');
      run('UPDATE applications SET status=? WHERE id=?', b.status, id); log(u, `application ${id} ${b.status}`); return { id, status: b.status };
    },
    draft(u, b) {
      const a = one('SELECT * FROM applications WHERE id=?', int(b.application_id, 'application_id')); need(a, 404, 'Application not found');
      const x = managed(u, a.unit_id); need(a.status === 'approved', 409, 'Application is not approved');
      date(b.start, 'start'); date(b.end, 'end'); need(b.end > b.start, 400, 'end must be after start');
      return { id: Number(run('INSERT INTO leases(application_id,unit_id,tenant_id,start,end,rent,deposit) VALUES(?,?,?,?,?,?,?)', a.id, a.unit_id, a.tenant_id, b.start, b.end, x.rent, x.rent * 2).lastInsertRowid) };
    },
    sign(u, id) { const l = lease(id); need(l.tenant_id === u.id, 403, 'Only the tenant can sign'); run('UPDATE leases SET signed=1 WHERE id=?', id); log(u, `sandbox signature on lease ${id}`); return { id, signed: true, legally_binding: false }; },
    activate: (u, id) => tx(() => {
      const l = lease(id); managed(u, l.unit_id); need(l.signed, 409, 'Lease is not signed');
      if (l.status === 'active') return { id, status: 'active', replayed: true };
      run("UPDATE leases SET status='active' WHERE id=?", id);
      const [y, m, d] = l.start.split('-').map(Number);
      for (let i = 0; ; i++) {
        const last = new Date(Date.UTC(y, m + i, 0)).getUTCDate();
        const due = new Date(Date.UTC(y, m - 1 + i, Math.min(d, last))).toISOString().slice(0, 10);
        if (due > l.end) break;
        run('INSERT INTO dues(lease_id,due_on,amount) VALUES(?,?,?)', id, due, l.rent);
      }
      log(u, `lease ${id} activated`); return { id, status: 'active' };
    }),
    leases: u => mine(u, all('SELECT * FROM leases')),
    dues: u => mine(u, all("SELECT d.*,l.tenant_id,l.unit_id,(d.paid=0 AND d.due_on<date('now')) overdue FROM dues d JOIN leases l ON l.id=d.lease_id ORDER BY due_on")),
    pay: (u, b, key) => tx(() => {
      need(typeof key === 'string' && key.length >= 8, 400, 'Idempotency-Key header (8+ characters) is required');
      const d = one('SELECT d.*,l.tenant_id FROM dues d JOIN leases l ON l.id=d.lease_id WHERE d.id=?', int(b.due_id, 'due_id')); need(d, 404, 'Due not found');
      need(d.tenant_id === u.id, 403, 'Not your rent due');
      const old = one('SELECT * FROM payments WHERE key=?', key);
      if (old) { need(old.due_id === d.id && old.amount === b.amount, 409, 'Key reused with a different request'); return { paid: true, replayed: true }; }
      need(!d.paid, 409, 'Already paid'); need(b.amount === d.amount, 400, 'Amount must equal the rent due');
      run('INSERT INTO payments VALUES(?,?,?)', key, d.id, b.amount); run('UPDATE dues SET paid=1 WHERE id=?', d.id); log(u, `sandbox payment for due ${d.id}`); return { paid: true };
    }),
    report(u, b) { tenantOnly(u); need(one("SELECT 1 FROM leases WHERE unit_id=? AND tenant_id=? AND status='active'", int(b.unit_id, 'unit_id'), u.id), 403, 'You have no active lease on this unit'); return { id: Number(run('INSERT INTO maintenance(unit_id,tenant_id,issue) VALUES(?,?,?)', b.unit_id, u.id, text(b.issue, 'issue')).lastInsertRowid) }; },
    tickets: u => u.role === 'facility' ? all('SELECT * FROM maintenance') : mine(u, all('SELECT * FROM maintenance')),
    advance(u, id, b) {
      need(['facility', 'admin'].includes(u.role), 403, 'Facility managers only');
      const t = one('SELECT * FROM maintenance WHERE id=?', id); need(t, 404, 'Ticket not found');
      need({ open: 'assigned', assigned: 'done' }[t.status] === b.status, 409, `Cannot move ${t.status} to ${b.status}`);
      const cost = b.cost ?? 0; need(Number.isInteger(cost) && cost >= 0, 400, 'cost must be zero or more');
      run('UPDATE maintenance SET status=?,assignee=?,cost=? WHERE id=?', b.status, u.id, cost, id); return { id, status: b.status };
    },
    analytics(u) {
      need(['owner', 'broker', 'admin'].includes(u.role), 403, 'Not allowed');
      const units = all('SELECT * FROM units').filter(x => manages(u, x)), ids = new Set(units.map(x => x.id));
      const input = { units, occupied: s.units().filter(x => ids.has(x.id) && x.state === 'occupied').length,
        dues: s.dues(u), maintenance: s.tickets(u) };
      return JSON.parse(execFileSync('python3', [path.join(__dirname, '../analytics/analytics.py')], { input: JSON.stringify(input), timeout: 5000 }));
    },
  };
  return s;
}
module.exports = { service, Fail };
