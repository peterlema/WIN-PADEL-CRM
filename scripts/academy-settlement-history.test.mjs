import assert from 'node:assert/strict'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {createServer} from 'vite'

const day1='2026-12-03',day2='2026-12-04',paymentDate='2026-12-05'
const lesson={courts:['Cancha 1'],classKind:'TRADICIONAL',author:'Recepción demo'}
const classes=[
 {...lesson,id:'a',date:day1,start:'09:00',participants:2,gross:100,teacherPay:60,winNet:40},
 {...lesson,id:'b',date:day1,start:'10:00',participants:2,gross:100,teacherPay:60,winNet:40},
 {...lesson,id:'c',date:day1,start:'11:00',participants:1,gross:60,teacherPay:30,winNet:30},
 {...lesson,id:'d',date:day2,start:'11:00',participants:1,gross:60,teacherPay:30,winNet:30},
]
const mixed={id:'mixed',paymentDate,cash:55,transfer:45,author:'Caja demo'}
const receipts=[
 {...mixed,activityDate:day1,allocated:70},
 {...mixed,activityDate:day2,allocated:30},
 {id:'old-credit',activityDate:day2,paymentDate,cash:0,transfer:0,allocated:5},
]
const report={classes,receipts,balance:{days:[{date:day1,pending:40},{date:day2,pending:-5}],credit:0}}

const server=await createServer({server:{middlewareMode:true,ws:false},appType:'custom'})
try{
 const {TeacherHistoryDays}=await server.ssrLoadModule('/src/components/TeacherClassHistory.jsx')
 const render=(report,props={})=>renderToStaticMarkup(createElement(TeacherHistoryDays,{report,...props}))
 const before=structuredClone(report)
 const html=render(report,{onEdit:()=>{},initialDate:day2})
 assert.match(html,/Clases dictadas en el mes 4/)
 assert.match(html,/2 clases de 2 alumnos/)
 assert.match(html,/1 clase de 1 alumno/)
 assert.match(html,/09:00 · Cancha 1/)
 assert.match(html,/Asistentes/)
 for(const [label,amount] of [['Bruto',260],['Profesor',150],['Neto WIN',110],['Pendiente',40],['Saldo a favor del profesor',5]]){
  assert.match(html,new RegExp(label+' \\$\\s*'+amount+'(?!\\d)'))
 }
 assert.match(html,/<details[^>]*open=""[^>]*><summary><strong>04\/12\/2026/)
 assert.equal((html.match(/Editar clase/g)||[]).length,4)
 assert.match(html,/Fecha de cobro o aplicación/)
 assert.match(html,/05\/12\/2026 · Aplicación de saldo/)
 const [paymentTable]=html.split('Cobros vinculados a las jornadas del mes')[1].split('</table>')
 assert.match(paymentTable,/05\/12\/2026/)
 assert.match(paymentTable,/03\/12\/2026 · 04\/12\/2026/)
 assert.match(paymentTable,/Efectivo/)
 assert.match(paymentTable,/Transferencia/)
 assert.match(paymentTable,/\$\s*55\b/)
 assert.match(paymentTable,/\$\s*45\b/)
 assert.equal((paymentTable.match(/Caja demo/g)||[]).length,1,'Un mismo cobro aparece una sola vez al dividirse entre jornadas')
 assert.deepEqual(report,before)
 assert.match(render({classes:[],receipts:[]}),/No hay clases dictadas/)
 console.log('PASS historial: asistencia, bruto, profesor, neto, pendiente y excedente, fechas y cobro mixto único para varias jornadas')
}finally{await server.close()}
