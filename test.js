import {test} from 'node:test'
import assert from 'node:assert/strict'
import {application} from './server.js'
import {once} from 'node:events'

test('limits, expiry, races and input validation',async t=>{
  let now=0
  const server=application(':memory:',()=>now).listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const base='http://127.0.0.1:'+server.address().port
  const token='a'.repeat(64)
  const body={token,ttl:600,views:1,payload:'b'.repeat(64)}
  const post=async(path,data,origin=base)=>(await fetch(base+path,{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(data)})).status
  const reveal=()=>post('/reveal',{token})
  const statusId=createHash('sha256').update(token).digest('hex')
  const status=()=>post('/status',{statusId})
  assert.equal(await post('/status',{token}),400)
  assert.equal(await status(),404)
  for(const bad of [{ttl:1},{views:0},{views:6},{token:'bad'},{payload:'bad'}])
    assert.equal(await post('/create',{...body,...bad}),400)
  assert.equal(await post('/create',body,'https://example.org'),403)
  for(const views of [1,3]){
    assert.equal(await post('/create',{...body,views}),201)
    assert.equal(await post('/create',body),409)
    assert.equal(await status(),204)
    assert.equal(await status(),204)
    const results=await Promise.all(Array.from({length:15},reveal))
    assert.equal(results.filter(code=>code===200).length,views)
    assert.equal(results.filter(code=>code===404).length,15-views)
    assert.equal(await status(),404)
  }
  assert.equal(await post('/create',body),201)
  now=600000
  assert.equal(await status(),404)
  assert.equal(await reveal(),404)
})

import { seal, unlock, unpack, read } from './public/protocol.js'
import { createHash, hkdfSync } from 'node:crypto'

test('independent sender links, HKDF interoperability and tamper rejection',async()=>{
  const message='🔐'.repeat(1000)
  const a=await seal(message)
  const b=await seal(message)
  assert.notEqual(a.token,b.token)
  const seed=unpack(a.code,32)
  const good=await unlock(seed)
  assert.equal(good.token,a.token)
  assert.equal(good.key.extractable,false)
  assert.equal(await read(a.payload,good.key),message)
  const wrong=await unlock(unpack(b.code,32))
  await assert.rejects(read(a.payload,wrong.key))
  const modified=Buffer.from(a.payload,'base64')
  modified[20]^=1
  await assert.rejects(read(modified.toString('base64'),good.key))
  assert.throws(()=>unpack(a.code.slice(1),32))
  const token=hkdfSync('sha256',seed,Buffer.alloc(32),'Passhole s2 lookup',32)
  assert.equal(Buffer.from(token).toString('hex'),a.token)
})

test('protected links require both factors and do not share lookup tokens with s2',async()=>{
  const phrase='correct test phrase only'
  const link=await seal('sample',phrase)
  const seed=unpack(link.code,32)
  const right=await unlock(seed,false,phrase)
  const wrong=await unlock(seed,false,'different test phrase')
  assert.equal(right.token,link.token)
  assert.notEqual(wrong.token,link.token)
  assert.notEqual((await unlock(seed)).token,link.token)
  assert.equal(await read(link.payload,right.key),'sample')
  await assert.rejects(read(link.payload,wrong.key))
  await assert.rejects(seal('sample','short'))
})
