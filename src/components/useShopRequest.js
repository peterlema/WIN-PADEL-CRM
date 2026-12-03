import {useEffect,useRef,useState} from 'react'
import {localStore} from '../environment.js'
import {callApi} from '../api.js'
import {readShopRequest,submitShopRequest,recoverShopRequest} from '../shopTransactions.js'
export default function useShopRequest(onConfirmed){
 const [owner,setOwner]=useState(''),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[status,setStatus]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('')
 const active=useRef(false),callback=useRef(onConfirmed);callback.current=onConfirmed
 useEffect(()=>{let live=true;callApi('me').then(r=>live&&setOwner(r.user.id)).catch(e=>live&&setError(e.message));return()=>{live=false}},[])
 async function finish(r){setUncertain(false);setStatus('');setNotice('Operación confirmada.');try{await callback.current?.(r)}catch(e){setError('Se guardó la operación. Actualizá la pantalla: '+e.message)}}
 function failure(e){setError(e.message);setUncertain(e.uncertain===true);setStatus(e.state||'')}
 async function recover(retry=false){if(active.current||!owner)return;active.current=true;setBusy(true);setError('');try{const r=await recoverShopRequest({call:callApi,storage:localStore,owner,retry});if(r.state==='CONFIRMED')await finish(r)}catch(e){failure(e)}finally{active.current=false;setBusy(false)}}
 useEffect(()=>{if(owner){try{if(readShopRequest(localStore,owner))recover(false)}catch(e){setError(e.message);setUncertain(true)}}},[owner])
 async function run(action,payload){if(active.current||!owner||uncertain)return;active.current=true;setBusy(true);setError('');setNotice('');try{await finish(await submitShopRequest({call:callApi,storage:localStore,owner,action,payload:{...payload,requestId:payload.requestId||crypto.randomUUID()}}))}catch(e){failure(e)}finally{active.current=false;setBusy(false)}}
 return {run,recover,busy,uncertain,status,error,notice,ready:!!owner,setError,setNotice}
}
