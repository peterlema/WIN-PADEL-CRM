import {sessionStore} from '../environment.js'
const profiles = {ADMIN:{name:'Administración demo',character:'a'},RECEPTION:{name:'Recepción demo',character:'b'},BAR:{name:'Bar demo',character:'c'}}
let role = new URLSearchParams(window.location.hash.split('?')[1]).get('perfil') || (window.location.hash.startsWith('#/demo/bar') ? 'BAR' : 'ADMIN')
if (!profiles[role]) role = 'ADMIN'
export const demoRole = () => role
export const demoToken = () => profiles[role].character.repeat(64)
export function changeDemoRole(value){
 if (!profiles[value]) return
 role=value; sessionStore.setItem('win_session_token',demoToken())
 window.history.replaceState(null,'','#/demo/caja?perfil='+role)
 window.dispatchEvent(new Event('win-demo-role'))
}
export function installDemoSession(){
 sessionStore.setItem('win_session_token',demoToken())
 const realFetch=window.fetch.bind(window)
 // Defense in depth: even an old upload adapter cannot contact production from demo.
 window.fetch=(input,init={})=>{
  const url=new URL(typeof input==='string'||input instanceof URL?String(input):input.url,window.location.href)
  const method=String(init.method||input?.method||'GET').toUpperCase()
  if(url.origin!==window.location.origin||/\/(functions|rest|auth|storage)\/v1\//.test(url.pathname)||!['GET','HEAD'].includes(method))
   return Promise.reject(new Error('La demo está aislada: esta solicitud no se envió a ningún servidor.'))
  return realFetch(input,init)
 }
}
