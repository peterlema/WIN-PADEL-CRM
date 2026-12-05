# ADM-02 — Persistencia de revisión administrativa

Entrega del 05/12/2026. Candidata `0.26.10-adm02.2`. Rama `feat/adm-02-daily-control`.

## Alcance

Se conserva el componente independiente de la primera entrega y se agrega almacenamiento, API, adaptador React y CI exclusivos de Control Diario. La rama parte de `3fe6efc` (v0.26.8), la base aprobada de la primera etapa; `main` consultado ya corresponde a v0.26.9 (`4be3360`). No se incorporan aquí cambios de Eventos ni de Administración.

No se modifican `OperationalAdmin.jsx`, `win-api`, contratos financieros compartidos, tablas financieras, sus permisos ni sus disparadores. La migración sólo crea tablas y funciones `win_daily_control_*`, con disparadores de inmutabilidad sobre sus propias tablas de eventos y solicitudes. Las pruebas comparan las definiciones de funciones, permisos de tablas y disparadores de origen antes/después de aplicar la migración en una base desechable.

No se aplica ninguna migración productiva, no se despliega ninguna función, no se integra a `main` y no se publica esta candidata.

## Archivos y contratos

| Entrega | Ubicación / contrato |
| --- | --- |
| Migración independiente | `supabase/migrations/20261205234524_win_daily_control.sql` |
| Definición revisable, idéntica a migración | `supabase/operations/daily-control.sql` |
| Endpoint nuevo | `supabase/functions/win-daily-control/` |
| RPC nuevo | `win_daily_control_api(p_token,p_action,p)` |
| Lectura / revalidación | `snapshot {date}` |
| Guardado | `review.save {date,status,note,sourceKey,expectedVersion,requestId}` |
| Recuperación idempotente | `request.status {requestId,payload}` |
| Punto de integración React | `src/features/daily-control/PersistentDailyControl.jsx` |
| CI y pruebas visuales | `.github/workflows/daily-control.yml`, `playwright.daily-control.config.js` |

La CLI oficial de Supabase generó el nombre de migración en el primer trabajo de CI. El archivo se incorporó a la rama con el mismo nombre y el contenido revisado. CI verifica igualdad byte a byte con `operations/daily-control.sql`. La CLI no está instalada ni disponible en la caché de este equipo; no se ejecutó ningún comando contra el proyecto productivo para generar el archivo.

## Persistencia y permisos

`win_daily_control_reviews` guarda jornada, estado `PENDING|REVIEWED|OBSERVED`, huella de origen, versión, responsable, fecha/hora del servidor, observación e invalidación. `win_daily_control_events` conserva el historial append-only de revisiones e invalidaciones con actor, fecha, estados anterior/nuevo y versión. `win_daily_control_requests` conserva la solicitud y su confirmación mínima idempotente; no duplica los movimientos financieros en su almacenamiento.

La autorización se valida en cada acción, incluso al recuperar solicitudes: sesión PIN existente, rol ADMIN, personal activo y permiso CASH/VIEW existente. Recepción, Bar, otros roles y sesiones inválidas no pueden consultar ni revisar. No se amplía el RBAC de otros módulos. RLS habilitado, sin privilegios para `anon`/`authenticated`; tablas y RPC accesibles únicamente para el backend con `service_role`. Funciones SECURITY INVOKER con `search_path=''`; ningún secreto en el cliente. Responsable y fecha/hora provienen del servidor; el endpoint rechaza campos de identidad aportados por el cliente.

El proyecto actual representa un único club. No se crea un parámetro de organización ficticio ni se permite seleccionar un club desde el navegador. Si la arquitectura pasa a multiclub, será necesario ampliar las claves y la autorización antes de reutilizar estas tablas.

## Invalidación automática sin intervenir en Caja

Cada consulta y cada guardado revalida una huella SHA-256 calculada en servidor sobre las fuentes completas de la jornada, independientemente de los límites de las tablas visibles. Incluye turnos y movimientos de Recepción/Shop, Bar, operaciones, imputaciones docentes, correcciones, comprobantes, conciliación y auditoría vinculada. Las versiones de las filas (`xmin`) detectan actualizaciones que restauran valores anteriores entre dos consultas. Los movimientos y las auditorías existentes conservan las identidades de devoluciones y reversos.

Si cambia la evidencia, el servidor persiste `PENDING`, incrementa la versión y agrega un evento `INVALIDATED`. Se conserva la última observación, responsable y hora de revisión; quien figura en el evento de invalidación es el administrador que detectó el cambio al consultar. La autoría del movimiento se conserva en su auditoría de origen. Volver a los valores anteriores no restaura una revisión ya invalidada.

**Momento de invalidación:** se detecta y persiste automáticamente al consultar o intentar guardar Control Diario. La pantalla persistente consulta cada minuto mientras está visible y al recuperar el foco; durante la edición valida al guardar. No hay disparadores sobre módulos operativos ni un proceso continuo que actualice filas de revisión cerradas y nunca consultadas. Por eso el estado válido se obtiene por la API, que revalida, y no leyendo directamente la tabla de revisiones. Si Dirección requiere una notificación inmediata o invalidación al confirmar el movimiento, hace falta coordinar un hook en origen o una tarea de revalidación; no se instala en esta entrega.

La instantánea de fuentes usa funciones STABLE de lectura y reutiliza los totales existentes, sin duplicar reglas financieras. Los guardados de una misma jornada se serializan mediante un bloqueo asesor exclusivo del módulo; no se bloquean las tablas financieras. Un movimiento que confirme después de la instantánea se detectará en la siguiente consulta/revalidación. No se afirma una certificación en tiempo real ni conciliación bancaria.

## Concurrencia, errores y recuperación

- `sourceKey` y `expectedVersion` impiden confirmar una revisión con evidencia o revisión anterior. Los conflictos devuelven la instantánea actualizada, conservando la observación del editor.
- Las invalidaciones detectadas durante un conflicto se confirman en la base: el RPC devuelve un conflicto en su resultado, y el endpoint responde HTTP 409 después del commit. No se lanza una excepción SQL que deshaga esa invalidación.
- El identificador idempotente se valida contra actor y payload; solicitudes concurrentes idénticas devuelven el mismo evento. Dos revisiones distintas de la misma versión producen una confirmación y un conflicto.
- Una respuesta perdida conserva la solicitud, bloquea cambios/cierre y ofrece «Consultar guardado». Si existe confirmación, se recarga el estado actual sin reenviar; si no existe, se repite la misma solicitud. Un guardado confirmado con falla posterior de recarga no vuelve a enviarse.
- Auditoría y solicitudes impiden UPDATE/DELETE; sólo Control Diario escribe sus registros. Consultar no agrega movimientos de caja, no reclasifica históricos y no modifica stock ni auditoría operativa.

## Integración pendiente con W Administración

El punto de montaje es:

```jsx
import PersistentDailyControl from '../features/daily-control/PersistentDailyControl.jsx'
<PersistentDailyControl user={user}/>
```

No se agregó esta importación a `OperationalAdmin.jsx`. El componente anterior de sólo lectura sigue disponible. La nueva vista utiliza el endpoint exclusivo, no altera `callApi` ni el router compartido. La URL puede configurarse mediante `VITE_WIN_DAILY_CONTROL_API_URL`; su valor por defecto apunta a `win-daily-control` del proyecto actual. Ese endpoint todavía no está desplegado. El adaptador impide llamadas reales desde `#/demo`; el componente permite inyectar un repositorio aislado para integrar la demo después de coordinarlo.

Orden propuesto para una liberación posterior y coordinada: revisar migración y contratos, aplicar en entorno de prueba, desplegar únicamente `win-daily-control` con validación PIN en el RPC y verificación JWT de gateway desactivada para esa función, integrar el componente desde Administración, verificar permisos y recién después coordinar una publicación. Ninguno de esos pasos productivos se ejecuta aquí.

Las limitaciones de supervisión de la primera entrega permanecen visibles: comprobantes Bar/bancos no disponibles; historial de comprobantes de Recepción por fecha civil; detalle administrativo acotado y desacuerdos entre arqueo heredado y ledger operativo señalados como falta de dato. Una revisión administrativa no convierte esos límites en conciliación financiera certificada.

## Validación

Local: 22 pruebas de modelo/endpoint/adaptador y 11 pruebas de persistencia en PostgreSQL aislado aprobadas; compilación normal y de vista aislada aprobadas. CI agrega PostgreSQL 17 con conexiones independientes para concurrencia, verificación Deno del endpoint y recorridos Chrome/WebKit a 1280×800.

Los recorridos de navegador usan una base PostgreSQL WASM desechable por sesión, la migración real, el handler nuevo y el adaptador persistente. Prueban persistencia tras recargar, invalidación con borrador conservado, recuperación de respuesta perdida, denegación en servidor y los ocho recorridos de presentación de la primera etapa. El middleware de prueba se activa sólo con `vite.daily-control-test.config.js`, no se importa en el build productivo y no conoce credenciales productivas.

**CI final aprobado:** [ejecución 47585023182](https://github.com/peterlema/WIN-PADEL-CRM/actions/runs/47585023182), sobre el commit de código [`42d01d1`](https://github.com/peterlema/WIN-PADEL-CRM/commit/42d01d13ad32bbc48de0eeac030c7e11dfc87f20). Los tres trabajos finalizaron en `success`.

| Validación | Resultado |
| --- | --- |
| Modelo y carga | 15 aprobadas |
| Endpoint y adaptador | 7 aprobadas |
| Contratos existentes | Aprobado en base aislada |
| Persistencia en PostgreSQL WASM | 11 aprobadas |
| PostgreSQL 17 con conexiones independientes | 12 aprobadas, incluida concurrencia |
| Deno del endpoint nuevo | Aprobado |
| Build normal y build de prueba | Aprobados |
| Chrome, viewport 1280×800 | 13 recorridos aprobados |
| WebKit, viewport 1280×800 | 13 recorridos aprobados |

Las capturas y el informe HTML están en los artefactos de esa ejecución:

- [Chrome, capturas e informe](https://github.com/peterlema/WIN-PADEL-CRM/actions/runs/47585023182/artifacts/15960270325).
- [WebKit, capturas e informe](https://github.com/peterlema/WIN-PADEL-CRM/actions/runs/47585023182/artifacts/15959724279).
- [Migración exacta validada](https://github.com/peterlema/WIN-PADEL-CRM/actions/runs/47585023182/artifacts/15958959814).

La primera corrida detectó fallos de etiquetas accesibles al mostrar errores y resolución de dependencias Deno; se corrigieron y se repitieron los trabajos. La corrida final incluye la protección explícita que impide llamadas productivas desde demo. Las correcciones no tocaron el componente Modal compartido.

Verificación productiva posterior de sólo lectura: no existen `win_daily_control_reviews`, `win_daily_control_events` ni `win_daily_control_api` en Supabase; no está desplegada `win-daily-control`, y `win-api` sigue en v41. La evidencia de CI es de pruebas desechables, no de una migración productiva.

Los cambios posteriores al commit de código verificado son exclusivamente este cierre documental. La integración con Administración y cualquier migración/despliegue quedan para coordinación posterior con Dirección.
