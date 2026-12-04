export default function ClassSettlementBadge({booking}){
 const state=booking.kind==='CLASE'&&booking.status==='PERFORMED'?booking.classSettlement:null
 if(!state)return null
 return <span className={'m05-class-settlement '+state.status} role="img" aria-label={'Rendición del profesor: '+state.text} title={state.hint}>
  <span aria-hidden="true">{state.status==='SETTLED'?'✓ ':state.status==='PARTIAL'?'◐ ':''}{state.text}</span>
 </span>
}
