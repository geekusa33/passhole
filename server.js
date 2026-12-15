import {createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {httpServer} from './http.js'

export function application(path = ':memory:', clock = Date.now) {
  const db = new DatabaseSync(path)
  db.exec(`PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS secrets (
      token TEXT PRIMARY KEY, payload TEXT NOT NULL, expires INTEGER NOT NULL, remaining INTEGER NOT NULL
    );
    CREATE TRIGGER IF NOT EXISTS burn AFTER UPDATE OF remaining ON secrets
    WHEN NEW.remaining=0 BEGIN DELETE FROM secrets WHERE token=NEW.token; END;`)
  if(!db.prepare('PRAGMA table_info(secrets)').all().some(c=>c.name==='status_id')){
    db.exec('ALTER TABLE secrets ADD COLUMN status_id TEXT')
  }
  db.function('status_hash', token=>createHash('sha256').update(token).digest('hex'))
  db.exec('UPDATE secrets SET status_id=status_hash(token) WHERE status_id IS NULL')
  const available=db.prepare('SELECT 1 FROM secrets WHERE status_id=? AND remaining>0 AND expires>? LIMIT 1')
  const insert = db.prepare('INSERT OR IGNORE INTO secrets (token,payload,expires,remaining,status_id) VALUES (?,?,?,?,?)')
  const consume = db.prepare('UPDATE secrets SET remaining=remaining-1 WHERE token=? AND expires>? AND remaining>0 RETURNING payload')
  const clean = db.prepare('DELETE FROM secrets WHERE expires<=?')
  const count = db.prepare('SELECT count(*) AS total FROM secrets')
  clean.run(clock())
  const timer = setInterval(()=>clean.run(clock()), 60000).unref()
  return httpServer({
    available: id=>Boolean(available.get(id,clock())),
    create({token,payload,ttl,views,statusId}) {
      if(count.get().total>=10000) return 503
      return insert.run(token,payload,clock()+ttl*1000,views,statusId).changes ? 201 : 409
    },
    consume: token => consume.get(token,clock())?.payload,
    close() { clearInterval(timer); db.close() }
  }, {clock})
}
if(import.meta.main){
  process.umask(0o077)
  const port=Number(process.env.PORT||4173)
  application('passhole.sqlite').listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port))
}
