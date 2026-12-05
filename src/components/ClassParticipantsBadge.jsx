import {classParticipants} from '../classParticipants.js'

export default function ClassParticipantsBadge({booking,compact=false}){
 const count=classParticipants(booking)
 if(!count||(compact&&!count.missing))return null
 return <span className={'m05-class-participants '+(count.missing?'incomplete':'complete')+(compact?' compact':'')} role="img" aria-label={count.text} title={count.text}>
  <span aria-hidden="true">{compact?'!':`${count.identified}/${count.expected} identificados`}</span>
 </span>
}
