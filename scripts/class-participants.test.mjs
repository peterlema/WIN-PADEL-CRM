import assert from 'node:assert/strict'
import {classParticipants} from '../src/classParticipants.js'
const row=(n,ids)=>({kind:'CLASE',lesson:{participants:n},participants:ids.map(id=>({id}))})
assert.equal(classParticipants({kind:'RESERVA'}),null)
assert.equal(classParticipants({kind:'CLASE'}),null)
assert.deepEqual(classParticipants(row(4,['a','b'])),{expected:4,identified:2,missing:2,text:'2 de 4 alumnos identificados · faltan 2 por identificar'})
assert.equal(classParticipants(row(4,['a','a','',null,'b'])).identified,2)
assert.equal(classParticipants(row(4,[])).missing,4)
assert.equal(classParticipants(row(2,['a'])).text,'1 de 2 alumnos identificados · falta 1 por identificar')
assert.equal(classParticipants(row(4,['a','b','c','d'])).missing,0)
assert.equal(classParticipants(row(1,['a','b'])).identified,2)
console.log('PASS alumnos previstos e identificados, vacíos, duplicados y singular')
