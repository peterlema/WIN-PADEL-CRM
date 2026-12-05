import {COURTS,addDays,currentPosition,kindLabel,label,longDate,minutes,paymentLabel,shortDate,stateLabel} from '../calendarUtils.js'
import {classParticipants} from '../classParticipants.js'
import BookingPaymentBadge from './BookingPaymentBadge.jsx'
import ClassParticipantsBadge from './ClassParticipantsBadge.jsx'
import ClassSettlementBadge from './ClassSettlementBadge.jsx'
import {MoveGhost,MovePreview,useGridMove} from './CalendarMove.jsx'

export const isMatchClass=booking=>booking.kind==='CLASE'&&booking.lesson?.classKind==='PARTIDO'
export const isEventContinuation=booking=>booking.event&&booking.continuation===true
export const commercialEnd=booking=>minutes(booking.start)+Number(booking.event?(booking.eventDuration??booking.duration):booking.duration)

function BookingCard({booking,top,height,disabled,moving,interaction}){
 const name=booking.displayName||booking.name
 const match=isMatchClass(booking)
 const kind=match?'Clase-partido':kindLabel[booking.kind]||booking.kind
 const state=stateLabel(booking)
 const continuation=isEventContinuation(booking)
 const eventEnd=booking.event&&!continuation&&booking.eventDuration!=null?commercialEnd(booking):null
 const time=eventEnd>1440?booking.start+'–'+label(eventEnd)+' (+1 día)':booking.start+'–'+booking.end
 const end=continuation?label(booking.gridEndMinute):null
 const originDate=continuation?shortDate(booking.originDate||booking.businessDate):null
 const participants=classParticipants(booking)
 const payment=['RESERVA','ABONO'].includes(booking.kind)
  ?'Cobro: '+(paymentLabel[booking.paymentStatus]||'sin información')+(booking.priorPayment?' · Pagado anteriormente':'')
  :null
 const settlement=booking.classSettlement?.text
 const timeSummary=continuation?'Continúa desde '+originDate+' · '+label(booking.gridStartMinute)+'–'+end:time
 const summary=[kind+' '+name,timeSummary,booking.court,state,payment,settlement&&'Rendición del profesor: '+settlement,participants?.text].filter(Boolean).join(' · ')
 return <button type="button" className={['m05-booking',booking.kind,match&&'CLASE-PARTIDO',continuation&&'m05-dawn-booking',eventEnd>1440&&height>=52&&'m05-event-overnight',height<30&&'m05-booking--brief',moving&&'moving'].filter(Boolean).join(' ')}
  style={{top,height}} disabled={disabled} aria-label={summary} {...interaction}>
  <span className="m05-booking-heading">
   <strong title={name}>{name}</strong>
   {continuation&&<span className="m05-dawn-end">Hasta {end}</span>}
   {match&&<span className="m05-match-label">Partido</span>}
   <ClassParticipantsBadge booking={booking} compact/>
   <BookingPaymentBadge booking={booking}/>
  </span>
  <span className="m05-booking-meta">
   {continuation
    ?<span title={'Continúa desde '+originDate}>Continúa desde {originDate.slice(0,5)}</span>
    :<><span className="m05-booking-time">{time}</span><span className="m05-booking-state">{state}</span></>}
  </span>
  {height>=52&&settlement&&<ClassSettlementBadge booking={booking}/>}
 </button>
}

function TimeColumn({slots,first,pxPerMinute}){
 return <div className="m05-time-column" aria-hidden="true">
  {slots.map(minute=><span key={minute} style={{top:(minute-first)*pxPerMinute,height:30*pxPerMinute}}
   className={minute%60===0?'m05-hour':undefined}>{label(minute)}</span>)}
 </div>
}

function CourtColumn({date,court,rows,continuations,slots,first,last,createUntil,pxPerMinute,disabled,onCreate,onOpen,drag,bookingProps,columnProps}){
 return <div className="m05-court-column" aria-label={longDate(date)+' · Cancha '+court.slice(1)} {...columnProps(date,court)}>
  {slots.map(minute=>{
   const taken=rows.some(b=>minutes(b.start)<minute+30&&commercialEnd(b)>minute)
   const tail=continuations.find(b=>b.gridStartMinute<minute+30&&b.gridEndMinute>minute)
   const outside=minute>=createUntil
   return <button key={minute} type="button" className={['m05-empty',minute%60===0&&'m05-hour',tail&&'m05-dawn-occupied'].filter(Boolean).join(' ')}
    style={{top:(minute-first)*pxPerMinute,height:30*pxPerMinute}}
    aria-label={`Crear en ${court} ${date} ${label(minute)}`} title={tail?.name} disabled={disabled||taken||Boolean(tail)||outside} onClick={()=>onCreate(court,label(minute),date)}>
    <span aria-hidden="true">+</span>
   </button>
  })}
  {rows.map(booking=>{
   const start=minutes(booking.start),top=Math.max(first,start),end=Math.min(last,commercialEnd(booking))
   if(end<=top)return null
   return <BookingCard key={booking.id} booking={booking} top={(top-first)*pxPerMinute} height={(end-top)*pxPerMinute}
    disabled={disabled} moving={drag?.row.id===booking.id} interaction={bookingProps(booking,onOpen)}/>
  })}
  <MovePreview drag={drag} date={date} court={court} first={first} pxPerMinute={pxPerMinute}/>
 </div>
}

function DawnBand({columns,weekly,last,scale,disabled,onOpen}){
 const title=weekly?'Madrugada':'Madrugada de esta fecha'
 const slots=Array.from({length:Math.ceil(last/30)},(_,i)=>i*30)
 return <div className="m05-dawn-band" role="region" aria-label={title}>
  <h3 className="m05-dawn-title">{title}</h3>
  <div className="m05-dawn-columns">
   <div className="m05-dawn-time" aria-hidden="true">
    {slots.map(minute=><span key={minute} style={{top:minute*scale}}>{label(minute)}</span>)}
   </div>
   {columns.map(({date,court,continuations})=><div className="m05-dawn-court" key={date+court} data-dawn-date={date} data-dawn-court={court}>
    {continuations.map(booking=><BookingCard key={booking.id} booking={booking}
     top={booking.gridStartMinute*scale} height={(booking.gridEndMinute-booking.gridStartMinute)*scale}
     disabled={disabled} interaction={{'data-movable':false,onClick:()=>onOpen(booking)}}/>)}
   </div>)}
  </div>
 </div>
}

export default function CalendarGrid({date,weekly,rows,moveRows,settings,moveSettings,createUntil,allowMove,now,onCreate,onOpen,onMove,onReject,disabled,scrollRef,pxPerMinute}){
 const first=Number(settings.GRID_OPEN_MIN),last=Number(settings.GRID_CLOSE_MIN)
 const slots=Array.from({length:Math.ceil((last-first)/30)},(_,i)=>first+i*30)
 const dates=weekly?Array.from({length:7},(_,i)=>addDays(date,i)):[date]
 const board=weekly?'week':'day'
 const columns=dates.flatMap(date=>COURTS.map(court=>{
  const bookings=rows.filter(b=>b.date===date&&b.court===court&&b.status!=='CANCELLED')
  return {date,court,rows:bookings.filter(b=>!isEventContinuation(b)),continuations:bookings.filter(isEventContinuation)}
 }))
 const dawnEnd=Math.max(0,...columns.flatMap(({continuations})=>continuations.map(b=>b.gridEndMinute)))
 const dawnHeight=Math.ceil(dawnEnd/30)*30*pxPerMinute
 const {drag,bookingProps,columnProps}=useGridMove({rows:moveRows,settings:moveSettings,now,disabled:disabled||!allowMove,onMove,onReject,pxPerMinute})
 const columnPropsShared={slots,first,last,createUntil,pxPerMinute,disabled,onCreate,onOpen,drag,bookingProps,columnProps}
 return <>
  <MoveGhost drag={drag}/>
  <div className={`m05-${board}-scroll`} ref={scrollRef} tabIndex={0} role="region" aria-label={weekly?'Grilla semanal de canchas':'Grilla diaria de canchas'}>
   <div className={`m05-${board}-board`} style={{'--m05-grid-height':(last-first)*pxPerMinute+'px','--m05-dawn-track':dawnHeight?dawnHeight+'px':undefined}}>
    {weekly&&<div className="m05-week-day-head">
     <span>Día</span>{dates.map(day=><strong key={day}>{longDate(day)}</strong>)}
    </div>}
    <div className={`m05-${board}-${weekly?'court-head':'head'}`}>
     <span>Hora</span>{dates.flatMap(day=>COURTS.map(court=><strong key={day+court}>Cancha {court.slice(1)}</strong>))}
    </div>
    {dawnHeight>0&&<DawnBand columns={columns} weekly={weekly} last={dawnEnd} scale={pxPerMinute} disabled={disabled} onOpen={onOpen}/>}
    <TimeColumn slots={slots} first={first} pxPerMinute={pxPerMinute}/>
    <div className={weekly?'m05-week-columns':'m05-court-columns'}>
     {columns.map(column=><CourtColumn key={column.date+column.court} {...column} {...columnPropsShared}/>)}
    </div>
    {dates.map((day,index)=>{
     const position=currentPosition(day,now)
     if(position==null||position<first||position>last)return null
     return <div key={day} className="m05-now-line" role="img" aria-label={'Hora actual de Buenos Aires '+label(position)}
      style={{'--m05-now-offset':(position-first)*pxPerMinute+'px','--m05-day-index':index}}>
      <span>{label(position)}</span>
     </div>
    })}
   </div>
  </div>
 </>
}
