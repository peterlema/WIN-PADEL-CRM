import {useRef} from 'react'

// Synchronous guard: two submits in the same render must not send two requests.
// Keep existing request IDs, recovery and server validation in the caller.
export default function useActionLock(){
 const active=useRef(false)
 return {
  acquire(){if(active.current)return false;active.current=true;return true},
  release(){active.current=false},
  isActive(){return active.current},
 }
}
