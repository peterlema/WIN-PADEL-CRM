import {isDemo} from '../environment.js'
// Notification only: the server remains the source of truth for receipt state.
const channel=typeof window!=='undefined'&&typeof BroadcastChannel!=='undefined'?new BroadcastChannel('win-receipts-'+(isDemo?'demo':'live')):null
if(channel)channel.onmessage=()=>window.dispatchEvent(new Event('win-receipt-changed'))
export function receiptChanged(){
 window.dispatchEvent(new Event('win-receipt-changed'))
 channel?.postMessage('updated')
}
