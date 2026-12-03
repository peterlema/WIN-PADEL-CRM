import {classParticipants} from '../classParticipants.js'

export default function ClassParticipantsBadge({booking}){
 const count=classParticipants(booking)
 if(!count)return null
 return <span className={'m05-class-participants '+(count.missing?'incomplete':'complete')} role="img" aria-label={count.text} title={count.text}>
  <span aria-hidden="true">{count.missing?'⚠':'✓'} {count.identified}/{count.expected} identificados</span>
 </span>
}
