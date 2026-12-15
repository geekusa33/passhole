import { createHash } from 'node:crypto'
import { isIP } from 'node:net'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'

const files = new Map([
  ['/', readFileSync(new URL('./public/index.html',import.meta.url)), 'text/html; charset=utf-8'],
  ['/protocol.js', readFileSync(new URL('./public/protocol.js',import.meta.url)), 'text/javascript'],
  ['/app.js', readFileSync(new URL('./public/app.js',import.meta.url)), 'text/javascript'],
  ['/style.css', readFileSync(new URL('./public/style.css',import.meta.url)), 'text/css'],
  ['/mark.svg', readFileSync(new URL('./public/mark.svg',import.meta.url)), 'image/svg+xml'],
  ['/inter.woff2', readFileSync(new URL('./node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',import.meta.url)), 'font/woff2']
].map(([url,body,type]) => [url, {body,type}]))

export function httpServer(store, {clock=Date.now, hosted=false}={}) {
  let budget = 120, last = clock()
  let pendingCleanup, nextCleanup=0
  const server = createServer({requestTimeout:10000}, async (req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Cross-Origin-Opener-Policy','same-origin')
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
    const end = (status, data='')=>{
      if(status===429) res.setHeader('Retry-After','60')
      if(hosted && (status===429 || status>=500)) {
        console.warn(JSON.stringify({event:'request_rejected',status}))
      }
      res.writeHead(status).end(data)
    }
    if (hosted) res.setHeader('Strict-Transport-Security','max-age=31536000')
    if (!hosted && !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host)) return end(403)
    const file = files.get(req.url==='/opened'?'/':req.url)
    if(req.method==='GET' && file){
      res.setHeader('Content-Type',file.type)
      return end(200,file.body)
    }
    // A scheduler can only trigger due housekeeping. No parameters or record counts.
    if(req.method==='POST' && req.url==='/maintenance' && store.cleanup){
      if(clock()<nextCleanup) return end(204)
      try {
        pendingCleanup ??= store.cleanup().finally(()=>{pendingCleanup=undefined})
        await pendingCleanup
        nextCleanup=clock()+30000
        return end(204)
      }
      catch { return end(503) }
    }
    if(req.method!=='POST' || !['/create','/reveal','/status'].includes(req.url)) return end(404)
    if(req.headers['content-type']!=='application/json' ||
      ((hosted || req.headers.origin) && req.headers.origin!==(hosted?'https://':'http://')+req.headers.host) ||
      (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site']!=='same-origin')) return end(403)
    budget = Math.min(120,budget+(clock()-last)/500)
    last = clock()
    if(budget<1) return end(429)
    budget--
    try {
      if(store.allow){
        // CloudFront appends the viewer to XFF. Ignore untrusted leading entries.
        const edge=hosted && req.headers['x-forwarded-for']?.split(',').at(-1)?.trim()
        const address=edge && isIP(edge) ? edge : req.socket.remoteAddress || 'shared'
        if(!await store.allow(req.url,address)) return end(429)
      }
      let raw=''
      req.setEncoding('utf8')
      for await(const chunk of req){
        raw+=chunk
        if(raw.length>12000) return end(413)
      }
      const {token,payload,ttl,views,statusId}=JSON.parse(raw) ?? {}
      const validId=value=>typeof value==='string' && /^[a-f0-9]{64}$/.test(value)
      if(req.url==='/status'){
        if(!validId(statusId)) return end(400)
        return end(await store.available(statusId) ? 204 : 404)
      }
      if(!validId(token)) return end(400)
      if(req.url==='/reveal'){
        const payload=await store.consume(token)
        res.setHeader('Content-Type','text/plain')
        return payload ? end(200,payload) : end(404)
      }
      if(typeof payload!=='string'||payload.length<40||payload.length>11000||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(payload)||![600,3600,86400,604800].includes(ttl)||
        ![1,2,3,5].includes(views)) return end(400)
      if(statusId!==undefined && !validId(statusId)) return end(400)
      const id=statusId ?? createHash('sha256').update(token).digest('hex')
      return end(await store.create({token,payload,ttl,views,statusId:id}))
    }catch(error){
      if(error instanceof SyntaxError) return end(400)
      console.error('Secret storage request failed')
      return end(503)
    }
  })
  server.on('close',()=>store.close())
  return server
}
