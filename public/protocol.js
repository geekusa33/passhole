const utf8 = new TextEncoder()
const encode = bytes => btoa(String.fromCharCode(...bytes))
const decode = str => Uint8Array.from(atob(str), c => c.charCodeAt(0))
const fragment = bytes => encode(bytes).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
const hex = bytes => Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('')

export function unpack(code, size) {
  if (code.length !== Math.ceil(size*4/3) || !/^[\w-]+$/.test(code)) throw Error('Invalid link')
  const bytes = decode(code.replaceAll('-','+').replaceAll('_','/'))
  if (fragment(bytes) !== code) throw Error('Invalid link')
  return bytes
}

// Original unversioned links used the raw key and SHA-256 lookup.
export async function unlock(bytes,legacy=false,passphrase=null) {
  if (legacy) {
    const key=await crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['decrypt'])
    const token=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)))
    return {key,token}
  }
  // A wrong phrase derives a different lookup token, leaving the real view untouched.
  const protectedLink = passphrase !== null
  let seed = bytes
  if (protectedLink) {
    if (!passphrase.trim() || passphrase.length < 12 || passphrase.length > 256)
      throw Error('Invalid passphrase length')
    const password = await crypto.subtle.importKey('raw',utf8.encode(passphrase.normalize('NFC')),
      'PBKDF2',false,['deriveBits'])
    seed = await crypto.subtle.deriveBits({
      name:'PBKDF2',hash:'SHA-256',iterations:600000,salt:bytes
    },password,256)
  }
  const input = await crypto.subtle.importKey('raw',seed,'HKDF',false,['deriveBits','deriveKey'])
  const params = purpose => ({
    name:'HKDF',hash:'SHA-256',salt:new Uint8Array(32),
    info:utf8.encode((protectedLink?'Passhole p1 ':'Passhole s2 ')+purpose)
  })
  const key = await crypto.subtle.deriveKey(params('encryption'),input,
    {name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  const token = hex(new Uint8Array(await crypto.subtle.deriveBits(params('lookup'),input,256)))
  return {key,token}
}

// Never send the fragment or a usable reveal token for an availability check.
export async function statusIdentifier(bytes,protectedLink,legacy=false) {
  const input = protectedLink
    ? new Uint8Array([...utf8.encode('Passhole p2 status '),...bytes])
    : utf8.encode((await unlock(bytes,legacy)).token)
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',input)))
}

export async function seal(message,passphrase=null) {
  const bytes=crypto.getRandomValues(new Uint8Array(32))
  const {key,token}=await unlock(bytes,false,passphrase)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = await crypto.subtle.encrypt({name:'AES-GCM',iv},key,utf8.encode(message))
  const statusId=passphrase===null ? undefined : await statusIdentifier(bytes,true)
  return {token,statusId,payload:encode([...iv,...new Uint8Array(encrypted)]),code:fragment(bytes)}
}

export async function read(payload,key) {
  const data = decode(payload)
  const plain = await crypto.subtle.decrypt({name:'AES-GCM',iv:data.slice(0,12)},key,data.slice(12))
  return new TextDecoder('utf-8',{ignoreBOM:true,fatal:true}).decode(plain)
}
