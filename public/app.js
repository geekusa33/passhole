import { seal, unlock, read, unpack, statusIdentifier } from './protocol.js'
const $ = selector => document.querySelector(selector)
const icons = {
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 5 2.2Q12 12 12 14m0 3h.01',
  moon:'M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
  dice:'M6 3h12q3 0 3 3v12q0 3-3 3H6q-3 0-3-3V6q0-3 3-3ZM8 8h.4M16 8h.4M8 16h.4M16 16h.4M12 12h.4',
  eye:'M2 12Q12-4 22 12 12 28 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  timer:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
  flame:'M12 22C2 22 2 12 8 8q0 4 2 4Q14 8 11 2c11 6 12 20 1 20Z',
  down:'M6 9l6 6 6-6',
  link:'M10 13a5 5 0 0 0 7 .1l4-4a5 5 0 0 0-7-7l-2.3 2.3M14 11a5 5 0 0 0-7-.1l-4 4a5 5 0 0 0 7 7l2.3-2.3',
  shield:'M12 2 3 6v5q0 7 9 11 9-4 9-11V6ZM8 12l3 3 5-6',
  user:'M15 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M2 21v-2q0-5 9-5t9 5v2ZM18 11l5-5m-5 0 5 5',
  close:'M5 5l14 14M19 5 5 19'
}
icons.hidden=icons.eye+'M3 3l18 18'
function icon(node,name){
  node.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[name]+'"/></svg>'
}
document.querySelectorAll('i').forEach(node=>icon(node,node.dataset.icon))
$('#theme').onclick=()=>icon($('#theme i'),document.documentElement.classList.toggle('dark')?'sun':'moon')
$('#help').onclick=()=>$('dialog').showModal()
$('#close').onclick=()=>$('dialog').close()

const secret=$('#secret'), form=$('form'), output=$('#result textarea'), action=$('#action'), error=$('section > [role=alert]')
const limit=2000, lengthWarning=$('#lengthWarning')
function checkLength(){
  const length=secret.value.length
  $('#count').textContent=length.toLocaleString('en-US')+' / 2,000'
  lengthWarning.textContent=length>limit?'This secret exceeds 2,000 characters. Shorten it before creating a link.':''
  secret.setAttribute('aria-invalid',String(length>limit))
  return length<=limit
}
secret.onpaste=event=>{
  const pasted=event.clipboardData?.getData('text/plain').replace(/\r\n?/g,'\n')
  const retained=secret.value.length-(secret.selectionEnd-secret.selectionStart)
  if(pasted && retained+pasted.length>limit){
    event.preventDefault()
    lengthWarning.textContent='Paste cancelled. The secret would exceed 2,000 characters. Nothing was changed.'
  }
}
secret.oninput=()=>{
  error.textContent=''
  checkLength()
}
$('#generate').onclick=()=>{
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
  secret.value=Array.from(crypto.getRandomValues(new Uint8Array(24)),n=>alphabet[n%64]).join('')
  secret.oninput()
  expireAfter(300000)
}
if(!CSS.supports('-webkit-text-security','disc')) $('#hide').hidden=true
$('#hide').onclick=()=>{
  const masked=secret.classList.toggle('mask')
  icon($('#hide i'),masked?'hidden':'eye')
  $('#hide').ariaLabel=masked?'Show secret':'Hide secret'
}
async function post(path,data){
  const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),redirect:'error',credentials:'omit'})
  if(!response.ok) throw new Error(String(response.status))
  return response.text()
}
function panel(title,description,label,handler){
  $('.hero').hidden=true
  form.hidden=true
  $('#result').hidden=false
  $('#result h2').textContent=title
  $('#result p').textContent=description
  action.textContent=label
  action.onclick=handler
  action.disabled=false
  action.hidden=!label
}
const pass=$('#pass'), phrase=$('#phrase'), protect=$('#protect')
let deadline=0, timer, generation=0, revealed=false
function clearPage(){
  generation++
  clearTimeout(timer)
  deadline=0
  secret.value=output.value=pass.value=phrase.value=''
  output.hidden=$('#clear').hidden=$('#prompt').hidden=true
  error.textContent=''
  panel('Cleared','Sensitive fields were cleared from this page. Your clipboard may still contain a copy.','',null)
}
function expireAfter(ms){
  clearTimeout(timer)
  deadline=Date.now()+ms
  timer=setTimeout(clearPage,ms)
}
function checkExpiry(){
  if(deadline && Date.now()>=deadline) clearPage()
}
document.addEventListener('visibilitychange',checkExpiry)
window.addEventListener('focus',checkExpiry)
for(const event of ['input','click','keydown']){
  document.addEventListener(event,()=>{
    checkExpiry()
    if(!revealed && (secret.value||output.value||pass.value||phrase.value)) expireAfter(300000)
  },true)
}
$('#clear').onclick=clearPage
protect.ontoggle=()=>{
  pass.disabled=!protect.open
  pass.required=protect.open
  if(!protect.open) pass.value=''
  else pass.focus()
}
function show(text,title,description,label){
  $('#clear').hidden=false
  expireAfter(revealed?60000:300000)
  const current=generation
  output.hidden=false
  output.value=text
  panel(title,description,label,async()=>{
    try{
      await navigator.clipboard.writeText(output.value)
      if(current!==generation) return
      action.textContent='Copied!'
      setTimeout(()=>{if(current===generation) action.textContent=label},2000)
    }catch{
      if(current!==generation) return
      output.select()
      error.textContent='Copy the selected text manually.'
    }
  })
}
form.onsubmit=async event=>{
  event.preventDefault()
  if(!checkLength()) return
  if(!secret.value.trim()) {error.textContent='Enter a secret first.';return}
  error.textContent=''
  const protectedLink=protect.open
  const current=generation
  if(protectedLink && pass.value.trim().length<12){
    error.textContent='Enter a passphrase of at least 12 characters.'
    return
  }
  for(const control of form.elements) control.disabled=true
  try{
    const {token,payload,code,statusId}=await seal(secret.value,protectedLink?pass.value:null)
    if(current!==generation) return
    await post('/create',{token,payload,statusId,ttl:+$('#ttl').value,views:+$('#views').value})
    if(current!==generation) return
    secret.value=pass.value=''
    const choice=id=>$(id).selectedOptions[0].text
    show(location.origin+(protectedLink?'/#p2.':'/#s2.')+code,'Your link is ready',
      (protectedLink?'Share the passphrase separately. ':'Anyone with this link can reveal the secret. ')+'Expires in '+choice('#ttl')+' or after '+choice('#views')+'.','Copy link')
  }catch(e){
    if(current!==generation) return
    error.textContent=e.message==='429'?'Too many requests. Wait a minute and try again.':'Unable to encrypt or save. Check your connection and try again.'
    for(const control of form.elements) control.disabled=false
    pass.disabled=!protect.open
  }
}
function unavailable(description='This link is invalid, expired, or out of views.'){
  $('#prompt').hidden=true
  phrase.value=''
  error.textContent=''
  panel('Link unavailable',description,'',null)
}
async function available(statusId){
  try{
    await post('/status',{statusId})
    return true
  }catch(e){
    if(e.message==='404') return false
    throw e
  }
}
async function reveal(bytes,legacy,protectedLink,statusId){
  if(protectedLink && phrase.value.length<12){
    error.textContent='Enter the passphrase from the sender.'
    return
  }
  const current=generation
  phrase.disabled=true
  action.disabled=true
  error.textContent=''
  try{
    const {key,token}=await unlock(bytes,legacy,protectedLink?phrase.value:null)
    phrase.value=''
    if(current!==generation) return
    const message=await read(await post('/reveal',{token}),key)
    if(current!==generation) return
    revealed=true
    $('#prompt').hidden=true
    show(message,'Your secret','Clears from this page in 60 seconds. Your clipboard is separate.','Copy secret')
  }catch(e){
    if(current!==generation) return
    if(e.message==='429') error.textContent='Too many requests. Wait a minute and try again.'
    else if(e.message==='404' && protectedLink){
      // Distinguish a wrong phrase from a link consumed in another tab.
      const active=statusId ? await available(statusId).catch(()=>null) : null
      if(current!==generation) return
      if(active===false) unavailable()
      else error.textContent=active?'Incorrect passphrase. Try again.':'Incorrect passphrase or link unavailable.'
    }
    else if(e.message==='404') unavailable()
    else error.textContent='Could not verify or reveal the secret. A view may have been used.'
  }finally{
    phrase.disabled=action.disabled=false
  }
}
async function openLink(code){
  // The original p1 format has no lookup independent of the passphrase.
  const oldProtected=code.startsWith('p1.')
  const protectedLink=oldProtected || code.startsWith('p2.')
  const legacy=!protectedLink && !code.startsWith('s2.')
  let bytes
  try{
    bytes=unpack(legacy?code:code.slice(3),32)
  }catch{
    panel('Invalid link','Ask the sender for the complete link.','',null)
    return
  }
  const current=generation
  panel('Checking link…','No view will be used.','',null)
  try{
    const statusId=oldProtected?null:await statusIdentifier(bytes,protectedLink,legacy)
    const active=oldProtected || await available(statusId)
    if(current!==generation) return
    if(!active) return unavailable()
    panel(oldProtected?'Passphrase required':'A secret for you',
      'Revealing the secret uses a view. This may be your only chance to read it.',
      'Reveal secret',()=>reveal(bytes,legacy,protectedLink,statusId))
    $('#prompt').hidden=!protectedLink
    phrase.onkeydown=event=>{if(event.key==='Enter') action.click()}
  }catch(e){
    if(current!==generation) return
    panel('Could not check link',e.message==='429'?'Wait a minute and try again.':'Check your connection and try again.',
      'Try again',()=>openLink(code))
  }
}
if(location.hash){
  const code=location.hash.slice(1)
  // Retain only a non-sensitive marker across reloads, never the link key.
  history.replaceState(null,'','/opened')
  openLink(code)
}else if(location.pathname==='/opened'){
  unavailable('This page no longer has the key. Reopen the original link if it has views left.')
}else{
  form.hidden=false
}
window.addEventListener('hashchange',()=>location.reload())
window.addEventListener('pagehide',()=>{
  clearPage()
})
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload()})
