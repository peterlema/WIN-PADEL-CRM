import assert from 'node:assert/strict'
import {submitShopRequest,recoverShopRequest,readShopRequest} from '../src/shopTransactions.js'
const values=new Map(),storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)}
let posts=0,confirmed=null
const owner='shop-user',payload={requestId:'isolated-request',items:[{id:'p',quantity:1}]}
const call=async(action,p)=>{
 if(action==='shop.request.status')return confirmed?{state:'FOUND',result:confirmed}:{state:'NOT_FOUND'}
 posts++;confirmed={id:'sale',total:2000,lines:[]};throw Object.assign(new Error('Connection lost after commit'),{network:true})
}
const result=await submitShopRequest({call,storage,owner,action:'shop.sale.place',payload})
assert.equal(result.result.id,'sale');assert.equal(posts,1);assert.equal(readShopRequest(storage,owner),null)
let requests=[]
const offline=async(action,p)=>{requests.push([action,p]);if(action==='shop.request.status')return {state:'NOT_FOUND'};throw new Error('Network offline')}
await assert.rejects(()=>submitShopRequest({call:offline,storage,owner,action:'shop.sale.place',payload}),e=>e.uncertain&&e.state==='NOT_FOUND')
assert.deepEqual(readShopRequest(storage,owner).payload,payload)
await assert.rejects(()=>submitShopRequest({call:offline,storage,owner,action:'shop.sale.place',payload:{requestId:'different'}}),e=>e.uncertain)
const retry=async(action,p)=>{requests.push([action,p]);if(action==='shop.request.status')return {state:'NOT_FOUND'};assert.equal(p.requestId,payload.requestId);return {id:'retried',total:2000,lines:[]}}
assert.equal((await recoverShopRequest({call:retry,storage,owner,retry:true})).result.id,'retried')
assert.equal(readShopRequest(storage,owner),null)
await assert.rejects(()=>submitShopRequest({call:async()=>{throw Object.assign(new Error('No stock'),{outcome:'REJECTED',status:409})},storage,owner,action:'shop.sale.place',payload}))
assert.equal(readShopRequest(storage,owner),null)
console.log('PASS Shop recovery: lost response after commit, durable request, same-payload retry, blocked second sale and explicit rejection.')
