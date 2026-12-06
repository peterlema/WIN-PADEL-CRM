import {isDemo,demoMode,enterDemo,leaveDemo} from './environment.js'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import Calendario from './pages/Calendario.jsx'
import Bar from './pages/Bar.jsx'
import Shop from './pages/Shop.jsx'
import Administracion from './pages/OperationalAdmin.jsx'
import Configuracion from './pages/Configuracion.jsx'
import {installDemoSession,demoRole,changeDemoRole} from './demo/session.js'
import { callApi, clearToken, readToken } from './api.js'
import './styles.css'
import './calendario.css'
import './recepcion.css'
import './recepcion-v5.css'
import './bar.css'
import './admin.css'
import './config.css'
import './tema-win.css'
import './operations.css'
import './bar-daily.css'

// MODO DEMO (#/demo): pantallas de adentro con datos de ejemplo, sin iniciar sesión ni llamar al backend real.
const DEMO = isDemo
// #/demo/bar muestra la vista del empleado de Bar (sólo esa pestaña).
const DEMO_BAR = window.location.hash.startsWith('#/demo/bar')
if (DEMO) installDemoSession()
const RAIZ = DEMO ? '#/demo/caja' : '#/'
const CALENDARIO = DEMO ? '#/demo/calendario' : '#/calendario'
const SHOP = DEMO ? '#/demo/shop' : '#/shop'
const BAR = DEMO ? '#/demo/bar' : '#/bar'
const ADMIN = DEMO ? '#/demo/admin' : '#/admin'
const CONFIG = DEMO ? '#/demo/config' : '#/config'
const RECEPCION = '#/demo/caja'
const rutaDe = hash => (DEMO ? hash.replace(/^#\/demo\/?/, '') : hash.replace(/^#\/?/, '')).split('?')[0]

// Versión visible al pie: sube en package.json con cada cambio de código.
function Version() {
  return <footer className="version" aria-label="Versión de la aplicación">WIN Gestión v{__APP_VERSION__} · {__APP_COMMIT__}{DEMO ? ' · DEMO' : ''}</footer>
}

function DemoControls(){return <div className="demo-banner" role="status"><strong>DEMO · No afecta los datos reales</strong><span>Las pruebas se descartan al recargar. Personas, precios y saldos de ejemplo.</span><label>Perfil de prueba<select aria-label="Perfil de prueba" value={demoRole()} onChange={e=>changeDemoRole(e.target.value)}><option value="ADMIN">Administración</option><option value="RECEPTION">Recepción</option><option value="BAR">Bar</option></select></label><button type="button" onClick={()=>{if(window.confirm('¿Borrar las pruebas y reiniciar la demo?'))window.location.reload()}}>Reiniciar demo</button><button type="button" className="enlace" onClick={leaveDemo}>Salir de la demo</button></div>}

function Raiz() {
  const [hash, setHash] = useState(window.location.hash)
  const [token, setToken] = useState(readToken())
  const [rol, setRol] = useState(null)
  const [initializationError,setInitializationError]=useState('')
  const [barAccess,setBarAccess]=useState(false)
  const [shopAccess,setShopAccess]=useState(false)
  useEffect(() => {
    const onHash = () => {if(demoMode()!==DEMO){window.location.reload();return}setHash(window.location.hash)}
    const onProfile = () => {setRol(null);setToken(readToken());setHash(window.location.hash)}
    window.addEventListener('win-demo-role',onProfile)
    window.addEventListener('hashchange', onHash)
    const timer = setInterval(() => setToken(readToken()), 1000)
    return () => { window.removeEventListener('hashchange', onHash);window.removeEventListener('win-demo-role',onProfile); clearInterval(timer) }
  }, [])
  useEffect(() => {
    if (!token) { setRol(null); return }
    callApi('me').then(r => setRol(r.user.role)).catch(e => {if(DEMO){console.error('Demo initialization',e.message);setInitializationError('No se pudo preparar la demo. Reiniciala para volver a intentar. Los datos reales siguen intactos.')}else{clearToken();setToken(null)}})
    callApi('shop.access').then(r=>setShopAccess(r.allowed===true)).catch(()=>setShopAccess(false))
    callApi('bar.inventory.access').then(r=>setBarAccess(r.allowed===true)).catch(()=>setBarAccess(false))
  }, [token])
  const ruta = rutaDe(hash)
  const enCalendario = ruta === 'calendario'
  const enBar = ruta === 'bar'
  const enShop = ruta === 'shop'
  const enAdmin = ruta === 'admin'
  const enConfig = ruta === 'config'
  const enRecepcion = false
  async function salir() {
    if(DEMO){leaveDemo();return}
    try { await callApi('logout') } catch { /* la sesión local se cierra igual */ }
    clearToken(); setToken(null); window.location.hash = RAIZ
  }
  function salirDelDemo() {
    leaveDemo()
  }
  if (token && rol === null) return <><header className="marca"><div><h1>WIN <span>PADEL CLUB</span></h1><small>GESTIÓN · CAJA Y TURNOS</small></div></header><main className="centro">{DEMO?<><p>{initializationError||'Preparando demo aislada…'}</p>{initializationError&&<><button onClick={()=>window.location.reload()}>Reiniciar demo</button><button onClick={leaveDemo}>Volver al sistema real</button></>}</>:<p>Verificando sesión…</p>}</main><Version /></>
  if (token && rol === 'BAR') {
    return (
      <>
        {DEMO && <DemoControls/>}
        <header className="marca"><div><h1>WIN <span>PADEL CLUB</span></h1><small>GESTIÓN · BAR</small></div><span className="pill">Bar</span></header>
        <nav className="subnav" aria-label="Sesión"><span className="subnav-usuario">Bar / Buffet</span><button type="button" className="enlace" onClick={DEMO ? salirDelDemo : salir}>Salir</button></nav>
        <Bar soloVenta />
        <Version />
      </>
    )
  }
  return (
    <>
      {DEMO && <DemoControls/>}
      <header className="marca">
        <div><h1>WIN <span>PADEL CLUB</span></h1><small>GESTIÓN · CAJA Y TURNOS</small></div>
        <span className="pill">Módulo 01</span>
      </header>
      {token && (
        <nav className="subnav" aria-label="Secciones">
          <a href={RAIZ} className={enCalendario || enBar || enShop || enAdmin || enConfig || enRecepcion ? '' : 'activa'}>Recepción</a>
          <a href={CALENDARIO} className={enCalendario ? 'activa' : ''}>Calendario</a>
          {barAccess && <a href={BAR} className={enBar ? 'activa' : ''}>Bar / Buffet</a>}
          {shopAccess && <a href={SHOP} className={enShop?'activa':''}>Shop</a>}
          {rol === 'ADMIN' && <a href={ADMIN} className={enAdmin ? 'activa' : ''}>Administración</a>}
          {['ADMIN','MANAGER'].includes(rol) && <a href={CONFIG} className={enConfig ? 'activa' : ''}>Configuración</a>}
          {!DEMO&&<button type="button" className="enlace" onClick={enterDemo}>Probar demo</button>}
          {(enCalendario || enBar || enShop || enAdmin || enConfig) && <button type="button" className="enlace" onClick={salir}>Salir</button>}
        </nav>
      )}
      {enShop
        ? (token && shopAccess ? <Shop/> : <main className="centro"><p>No tenés permiso para ingresar a Shop.</p></main>)
        : enConfig
        ? (token && ['ADMIN','MANAGER'].includes(rol) ? <Configuracion /> : <main className="centro"><p>No tenés permiso para ingresar a Configuración.</p></main>)
        : enAdmin
        ? (token && rol === 'ADMIN' ? <Administracion user={{role:rol}} /> : <main className="centro"><p>No tenés permiso para ingresar a Administración.</p></main>)
        : enBar
          ? (token && barAccess ? <Bar soloVenta={rol === 'RECEPTION'} /> : <main className="centro"><p>No tenés permiso para ingresar al Bar.</p></main>)
        : enCalendario
          ? (token ? <Calendario /> : <main className="centro"><p>Ingresá primero desde <a href={RAIZ}>Recepción</a> para ver el calendario.</p></main>)
        : <App key={token} demo={DEMO} onExitDemo={leaveDemo}/>}
      <Version />
    </>
  )
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Raiz />
  </StrictMode>,
)
