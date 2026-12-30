const { DatabaseSync } = require('node:sqlite');
const { scryptSync } = require('node:crypto');
const hash = p => scryptSync(p, 'demo-salt', 32).toString('hex');
const overlap = e => `CREATE TRIGGER no_overlap_${e} BEFORE ${e} ON leases WHEN NEW.status='active' BEGIN
 SELECT RAISE(ABORT,'OVERLAP') WHERE EXISTS(SELECT 1 FROM leases WHERE unit_id=NEW.unit_id AND status='active'
 AND id IS NOT NEW.id AND start<=NEW.end AND end>=NEW.start); END;`;
function open(file = ':memory:') {
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA foreign_keys=ON;
  CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE,pass TEXT,role TEXT);
  CREATE TABLE IF NOT EXISTS units(id INTEGER PRIMARY KEY,title TEXT,owner_id INT REFERENCES users,broker_id INT REFERENCES users,
    city TEXT,lat REAL,lon REAL,rent INT CHECK(rent>0),value INT CHECK(value>0));
  CREATE TABLE IF NOT EXISTS inquiries(id INTEGER PRIMARY KEY,unit_id INT REFERENCES units,user_id INT REFERENCES users,message TEXT,visit_on TEXT);
  CREATE TABLE IF NOT EXISTS applications(id INTEGER PRIMARY KEY,unit_id INT REFERENCES units,tenant_id INT REFERENCES users,status TEXT DEFAULT 'submitted');
  CREATE UNIQUE INDEX IF NOT EXISTS one_open_app ON applications(unit_id,tenant_id) WHERE status IN('submitted','approved');
  CREATE TABLE IF NOT EXISTS leases(id INTEGER PRIMARY KEY,application_id INT UNIQUE REFERENCES applications,unit_id INT REFERENCES units,
    tenant_id INT REFERENCES users,start TEXT,end TEXT CHECK(end>start),rent INT,deposit INT,signed INT DEFAULT 0,status TEXT DEFAULT 'draft');
  CREATE TABLE IF NOT EXISTS dues(id INTEGER PRIMARY KEY,lease_id INT REFERENCES leases,due_on TEXT,amount INT,paid INT DEFAULT 0,UNIQUE(lease_id,due_on));
  CREATE TABLE IF NOT EXISTS payments(key TEXT PRIMARY KEY,due_id INT REFERENCES dues,amount INT);
  CREATE TABLE IF NOT EXISTS maintenance(id INTEGER PRIMARY KEY,unit_id INT REFERENCES units,tenant_id INT,issue TEXT,status TEXT DEFAULT 'open',assignee INT,cost INT DEFAULT 0);
  CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,user_id INT,action TEXT,at TEXT DEFAULT CURRENT_TIMESTAMP);
  ${overlap('INSERT').replace('TRIGGER','TRIGGER IF NOT EXISTS')}
  ${overlap('UPDATE').replace('TRIGGER','TRIGGER IF NOT EXISTS')}`);
  if (!db.prepare('SELECT 1 FROM users').get()) {
    const u = db.prepare('INSERT INTO users(email,pass,role) VALUES(?,?,?)');
    for (const r of ['owner', 'broker', 'tenant', 'prospect', 'facility', 'admin', 'owner2']) u.run(`${r}@demo.test`, hash('demo123'), r.replace('2', ''));
    const n = db.prepare('INSERT INTO units(title,owner_id,broker_id,city,lat,lon,rent,value) VALUES(?,?,?,?,?,?,?,?)');
    n.run('Lake View 2BHK', 1, 2, 'Bhopal', 23.25, 77.40, 18000, 4200000);
    n.run('Civil Lines Studio', 1, 2, 'Chhindwara', 22.06, 78.94, 8000, 1800000);
    n.run('Vijay Nagar 3BHK', 7, 2, 'Indore', 22.75, 75.89, 26000, 6500000);
  }
  return db;
}
module.exports = { open, hash };
