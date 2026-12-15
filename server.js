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
  const insert = db.prepare('INSERT OR IGNORE INTO secrets VALUES (?,?,?,?)')
  const consume = db.prepare('UPDATE secrets SET remaining=remaining-1 WHERE token=? AND expires>? AND remaining>0 RETURNING payload')
  const clean = db.prepare('DELETE FROM secrets WHERE expires<=?')
  const count = db.prepare('SELECT count(*) AS total FROM secrets')
  clean.run(clock())
  const timer = setInterval(()=>clean.run(clock()), 60000).unref()
  return httpServer({
    create({token,payload,ttl,views}) {
      if(count.get().total>=10000) return 503
      return insert.run(token,payload,clock()+ttl*1000,views).changes ? 201 : 409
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
