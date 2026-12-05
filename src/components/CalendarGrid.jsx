import {COURTS,addDays,currentPosition,kindLabel,label,longDate,minutes,paymentLabel,stateLabel} from '../calendarUtils.js'
import {classParticipants} from '../classParticipants.js'
import BookingPaymentBadge from './BookingPaymentBadge.jsx'
import ClassParticipantsBadge from './ClassParticipantsBadge.jsx'
import ClassSettlementBadge from './ClassSettlementBadge.jsx'
import {MoveGhost,MovePreview,useGridMove} from './CalendarMove.jsx'

export const isMatchClass=booking=>booking.kind==='CLASE'&&booking.lesson?.classKind==='PARTIDO'

function BookingCard({booking,top,height,disabled,moving,interaction}){
 const name=booking.displayName||booking.name
 const match=isMatchClass(booking)
 const kind=match?'Clase-partido':kindLabel[booking.kind]||booking.kind
 const state=stateLabel(booking)
 const time=booking.start+'–'+booking.end
 const participants=classParticipants(booking)
 const payment=['RESERVA','ABONO'].includes(booking.kind)
  ?'Cobro: '+(paymentLabel[booking.paymentStatus]||'sin información')+(booking.priorPayment?' · Pagado anteriormente':'')
  :null
 const settlement=booking.classSettlement?.text
 const summary=[kind+' '+name,time,booking.court,state,payment,settlement&&'Rendición del profesor: '+settlement,participants?.text].filter(Boolean).join(' · ')
 return <button type="button" className={['m05-booking',booking.kind,match&&'CLASE-PARTIDO',height<30&&'m05-booking--brief',moving&&'moving'].filter(Boolean).join(' ')}
  style={{top,height}} disabled={disabled} aria-label={summary} {...interaction}>
  <span className="m05-booking-heading">
   <strong title={name}>{name}</strong>
   {match&&<span className="m05-match-label">Partido</span>}
   <ClassParticipantsBadge booking={booking} compact/>
   <BookingPaymentBadge booking={booking}/>
  </span>
  <span className="m05-booking-meta">
   <span className="m05-booking-time">{time}</span>
   <span className="m05-booking-state">{state}</span>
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

function CourtColumn({date,court,rows,slots,first,last,pxPerMinute,disabled,onCreate,onOpen,drag,bookingProps,columnProps}){
 return <div className="m05-court-column" aria-label={longDate(date)+' · Cancha '+court.slice(1)} {...columnProps(date,court)}>
  {slots.map(minute=>{
   const taken=rows.some(b=>minutes(b.start)<minute+30&&minutes(b.start)+Number(b.duration)>minute)
   return <button key={minute} type="button" className={'m05-empty'+(minute%60===0?' m05-hour':'')}
    style={{top:(minute-first)*pxPerMinute,height:30*pxPerMinute}}
    aria-label={`Crear en ${court} ${date} ${label(minute)}`} disabled={disabled||taken} onClick={()=>onCreate(court,label(minute),date)}>
    <span aria-hidden="true">+</span>
   </button>
  })}
  {rows.map(booking=>{
   const start=minutes(booking.start),top=Math.max(first,start),end=Math.min(last,start+Number(booking.duration))
   if(end<=top)return null
   return <BookingCard key={booking.id} booking={booking} top={(top-first)*pxPerMinute} height={(end-top)*pxPerMinute}
    disabled={disabled} moving={drag?.row.id===booking.id} interaction={bookingProps(booking,onOpen)}/>
  })}
  <MovePreview drag={drag} date={date} court={court} first={first} pxPerMinute={pxPerMinute}/>
 </div>
}

export default function CalendarGrid({date,weekly,rows,settings,moveSettings,allowMove,now,onCreate,onOpen,onMove,onReject,disabled,scrollRef,pxPerMinute}){
 const first=Number(settings.GRID_OPEN_MIN),last=Number(settings.GRID_CLOSE_MIN)
 const slots=Array.from({length:Math.ceil((last-first)/30)},(_,i)=>first+i*30)
 const dates=weekly?Array.from({length:7},(_,i)=>addDays(date,i)):[date]
 const board=weekly?'week':'day'
 const {drag,bookingProps,columnProps}=useGridMove({rows,settings:moveSettings,now,disabled:disabled||!allowMove,onMove,onReject,pxPerMinute})
 const columnPropsShared={slots,first,last,pxPerMinute,disabled,onCreate,onOpen,drag,bookingProps,columnProps}
 return <>
  <MoveGhost drag={drag}/>
  <div className={`m05-${board}-scroll`} ref={scrollRef} tabIndex={0} role="region" aria-label={weekly?'Grilla semanal de canchas':'Grilla diaria de canchas'}>
   <div className={`m05-${board}-board`} style={{'--m05-grid-height':(last-first)*pxPerMinute+'px'}}>
    {weekly&&<div className="m05-week-day-head">
     <span>Día</span>{dates.map(day=><strong key={day}>{longDate(day)}</strong>)}
    </div>}
    <div className={`m05-${board}-${weekly?'court-head':'head'}`}>
     <span>Hora</span>{dates.flatMap(day=>COURTS.map(court=><strong key={day+court}>Cancha {court.slice(1)}</strong>))}
    </div>
    <TimeColumn slots={slots} first={first} pxPerMinute={pxPerMinute}/>
    <div className={weekly?'m05-week-columns':'m05-court-columns'}>
     {dates.flatMap(day=>COURTS.map(court=><CourtColumn key={day+court} date={day} court={court}
      rows={rows.filter(b=>b.date===day&&b.court===court&&b.status!=='CANCELLED')} {...columnPropsShared}/>))}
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
