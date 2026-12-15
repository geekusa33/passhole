import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {once} from 'node:events'
import {randomBytes,createHash} from 'node:crypto'
import {createDatabaseConnector} from '@aws-amplifygen3/db-js'
import pg from 'pg'
import {postgres} from './.amplify/compute/default/app/postgres.js'
import {httpServer} from './.amplify/compute/default/app/http.js'

const {local} = JSON.parse(readFileSync('amplify.local.json'))
const options = {backendUrl:local.endpoint,local:true}
assert.match(local.endpoint,/^http:\/\/(localhost|127\.0\.0\.1):\d+$/)
assert.ok(!process.env.AMPLIFY_BACKEND_BRANCH_ARN)
test('packaged server and Amplify dev server share atomic limits',async t=>{
  const pool = new pg.Pool(await createDatabaseConnector(options).pgConfig())
  t.after(()=>pool.end())
  const second = httpServer(await postgres(options),{hosted:true}).listen(0,'127.0.0.1')
  await once(second,'listening')
  t.after(()=>second.close())
  const dev='http://127.0.0.1:'+local.frontend_port
  const packaged='http://127.0.0.1:'+second.address().port
  const post=(base,path,body,origin=base===dev?base:base.replace('http:','https:'))=>
    fetch(base+path,{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(body)})
  const home=await fetch(packaged)
  assert.equal(home.status,200)
  assert.ok(home.headers.has('strict-transport-security'))
  assert.equal(home.headers.get('cache-control'),'no-store')
  const token=randomBytes(32).toString('hex')
  const statusId=createHash('sha256').update(token).digest('hex')
  const status=async()=> (await post(packaged,'/status',{statusId})).status
  const sample={token,payload:randomBytes(64).toString('base64'),views:1,ttl:600}
  const query=sql=>pool.query(sql,[token])
  const count=async()=>(await query('SELECT 1 FROM public.secrets WHERE token=$1')).rowCount
  assert.equal((await post(packaged,'/create',sample,'https://example.org')).status,403)
  for (const views of [1,3]) {
    assert.equal((await post(dev,'/create',{...sample,views})).status,201)
    assert.equal((await post(packaged,'/create',sample)).status,409)
    assert.equal(await status(),204)
    await query('UPDATE public.secrets SET status_id=NULL WHERE token=$1')
    assert.equal(await status(),204)
    const responses=await Promise.all(Array.from({length:16},(_,i)=>
      post(i%2?dev:packaged,'/reveal',{token})))
    assert.equal(responses.filter(r=>r.status===200).length,views)
    for(const res of responses){
      if(res.status===200) assert.equal(await res.text(),sample.payload)
      else assert.equal(res.status,404)
    }
    assert.equal(await count(),0)
    assert.equal(await status(),404)
  }
  assert.equal((await post(packaged,'/create',sample)).status,201)
  const access=await pool.query(`SELECT has_table_privilege(role, 'public.secrets', 'SELECT,INSERT,UPDATE,DELETE') AS allowed
    FROM (VALUES ('anon'::name),('authenticated'::name)) AS roles(role)`)
  assert.ok(access.rows.every(row=>!row.allowed))
  await query('UPDATE public.secrets SET expires=now() WHERE token=$1')
  assert.equal(await status(),404)
  assert.equal((await post(dev,'/reveal',{token})).status,404)
  assert.equal(await count(),0)
})

test('branch binding, cleanup and distributed quota isolation',async t=>{
  await assert.rejects(postgres(options,'restored-test-branch'),/branch mismatch/)
  const a=await postgres(options), b=await postgres(options)
  const pool=new pg.Pool(await createDatabaseConnector(options).pgConfig())
  t.after(()=>Promise.all([a.close(),b.close(),pool.end()]))
  const client=randomBytes(16).toString('hex')
  const results=await Promise.all(Array.from({length:13},(_,i)=>(i%2?a:b).allow('/create',client)))
  assert.equal(results.filter(Boolean).length,12)
  assert.equal(await a.allow('/reveal',client),true)
  assert.equal(await b.allow('/create',client+'2'),true)
  const token=randomBytes(32).toString('hex')
  await pool.query("INSERT INTO public.secrets VALUES ($1,repeat('a',64),now()-interval '1 second',1)",[token])
  await pool.query('UPDATE public.passhole_state SET cleaned_at=NULL')
  await a.cleanup()
  assert.equal((await pool.query('SELECT 1 FROM public.secrets WHERE token=$1',[token])).rowCount,0)
})
