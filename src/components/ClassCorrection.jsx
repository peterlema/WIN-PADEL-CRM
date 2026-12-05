import {useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {callApi} from '../api.js'
import {formatMoney,moneyInputValue,parseMoneyInput} from '../money.js'
import Modal from './Modal.jsx'
import MoneyInput from './MoneyInput.jsx'
import useActionLock from './useActionLock.js'

export default function ClassCorrection({operationId,onClose,onChanged}){
 const [record,setRecord]=useState(null),[lesson,setLesson]=useState(null),[reason,setReason]=useState('')
 const [quote,setQuote]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(null)
 const request=useRef(crypto.randomUUID())
 const saving=useActionLock()
 useEffect(()=>{let alive=true;callApi('ops.class.get',{operationId}).then(r=>{if(!alive)return;setRecord(r);setLesson({...r.lesson,...Object.fromEntries(['gross','teacherPay','winAmount'].map(k=>[k,moneyInputValue(r.lesson[k])]))})}).catch(e=>alive&&setError(e.message));return()=>{alive=false}},[operationId])
 const numeric=()=>({...lesson,...Object.fromEntries(['gross','teacherPay','winAmount'].map(k=>[k,parseMoneyInput(lesson[k],{empty:0})])),exceptionReason:reason||lesson.exceptionReason})
 useEffect(()=>{if(!record||!lesson)return;let alive=true;setQuote(null)
  callApi('ops.class.quote',{operationId,revision:record.revision,lesson:numeric(),reason}).then(r=>alive&&setQuote(r)).catch(e=>alive&&setQuote({error:e.message}))
  return()=>{alive=false}
 },[record,JSON.stringify(lesson),reason])
 const locked=busy||!!uncertain
 const close=()=>{if(!locked&&!saving.isActive())onClose()}
 const finish=()=>{onChanged?.();onClose()}
 async function save(payload){if(!saving.acquire())return;setBusy(true);setError('')
  try{await callApi('ops.class.correct',payload);finish()}catch(e){setError(e.message);if(e.network)setUncertain(payload)}finally{saving.release();setBusy(false)}
 }
 return createPortal(<Modal titulo="Editar clase anterior" onCerrar={close} busy={busy} closeDisabled={!!uncertain} footer={<><button type="button" className="secundario" disabled={locked} onClick={close}>Cancelar</button><button type="submit" form="class-correction" disabled={locked||!record||!quote||!!quote.error}>{busy?'Guardando…':'Guardar y cerrar'}</button></>}>
  {record&&lesson?<form id="class-correction" className="win-rec-form" onSubmit={e=>{e.preventDefault();e.stopPropagation();save({requestId:request.current,operationId,revision:record.revision,lesson:numeric(),reason})}}>
   <p>{record.teacher} · {record.date.split('-').reverse().join('/')} · {record.start?.slice(0,5)} · {record.courts.join(', ')}</p>
   <fieldset disabled={locked}><label>Alumnos que asistieron<select value={lesson.participants} onChange={e=>setLesson(l=>({...l,participants:Number(e.target.value)}))}>{[1,2,3,4].map(n=><option key={n} value={n}>{n}</option>)}</select></label>
    {lesson.classKind==='PARTIDO'?<label>Importe correspondiente a WIN ($)<MoneyInput required value={lesson.winAmount} onChange={e=>setLesson(l=>({...l,winAmount:e.target.value}))}/></label>:<>
     <label className="ops-check"><input type="checkbox" checked={!!lesson.exception} onChange={e=>setLesson(l=>({...l,exception:e.target.checked}))}/>Usar importes acordados / excepción</label>
     {lesson.exception&&[['gross','Total real de la clase ($)'],['teacherPay','Remuneración del profesor ($)']].map(([key,label])=><label key={key}>{label}<MoneyInput required value={lesson[key]} onChange={e=>setLesson(l=>({...l,[key]:e.target.value}))}/></label>)}
    </>}
    <p role="status">{quote?.error||(!quote?'Calculando…':`Total ${formatMoney(quote.gross)} · Profesor ${formatMoney(quote.teacherPay)} · WIN ${formatMoney(quote.winNet)}`)}</p>
    <label>Motivo de la corrección<textarea required minLength={5} maxLength={400} value={reason} onChange={e=>setReason(e.target.value)}/></label>
   </fieldset>
   <p>Se recalcula el pendiente de esa jornada. Si ya rindió de más, la diferencia queda a favor del profesor. Los cobros registrados se conservan.</p>
  </form>:!error&&<p role="status">Consultando clase…</p>}
  {error&&<p className="error" role="alert">{error}</p>}
  {uncertain&&<button type="button" disabled={busy} onClick={()=>save(uncertain)}>Comprobar guardado y reintentar sin duplicar</button>}
 </Modal>,document.body)
}
