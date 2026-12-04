import {useEffect,useRef} from 'react'

function reveal(element, focus) {
 const dialog=element.closest('dialog')
 if(dialog&&!dialog.open)return
 const behavior=window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'
 element.scrollIntoView({block:'start',inline:'nearest',behavior})
 if(focus)element.focus({preventScroll:true})
}

export function revealCalendarDetails(event) {
 const details=event.currentTarget
 if(details.open){
  const content=details.querySelector('summary')?.nextElementSibling
  if(content)reveal(content,false)
 }
}

export default function CalendarReveal({as:Tag='p',watch,focus=true,children,...props}) {
 const ref=useRef(null)
 useEffect(()=>{
  const frame=requestAnimationFrame(()=>{if(ref.current)reveal(ref.current,focus)})
  return()=>cancelAnimationFrame(frame)
 },[watch,focus])
 return <Tag {...props} ref={ref} tabIndex={focus?-1:undefined}>{children}</Tag>
}
