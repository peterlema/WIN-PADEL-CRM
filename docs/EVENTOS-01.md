# EVENTOS-01 — Cancha Abierta semanal

Estado: implementación mínima en rama `feat/events-weekly`; requiere revisión coordinada de Calendario, Caja y Administración antes de integrar o desplegar.

## Verificación inicial

- GitHub `main` observado: `bb48464eac5f405e45f168fcffdd070011eccea7` (package 0.26.4). Rama actualizada a esa base, conservando pagos anteriores e indicador de rendición.
- Supabase `cqvoherekzntmhyzdidj`: sin tablas de series, ediciones o inscripciones de eventos; `win-api` activo v38 observado. Sólo consultas de lectura.
- Existía EVENTO en Recepción operativa: actividad multicancha realizada, participantes como cantidad y cobro de la misma jornada. También existían bloqueos EVENTO en reservas, catálogo de clientes, recurrencias semanales de clases/abonos y consolidado EVENTO en Administración.
- La versión del frontend desplegado no pudo confirmarse: la red del entorno no permitió consultar la web. No inferirla de package.json ni de la versión de Edge.

## Implementación y uso

Calendario → Crear evento → elegir nombre/tipo, fecha, horario, duración, canchas, responsable, profesores, cupo y cuatro importes explícitos (inscripción, profesores, organizador y otros costos). Marcar repetición semanal para una serie indefinida. Cero es un acuerdo válido; no hay porcentajes ni costos predeterminados.

Calendario → Eventos permite filtrar fechas, buscar eventos y abrir cada edición. Una edición puede modificarse, reprogramarse, cambiar canchas/duración o cancelarse sin cambiar el resto. Los bloques del Calendario abren el mismo gestor. Pausar, reactivar y finalizar son acciones de la serie; finalizar es definitivo.

“Cambiar próximas ediciones” toma la fecha indicada como inicio del nuevo patrón semanal. Las ediciones anteriores al corte quedan congeladas y las ediciones ya abiertas conservan sus condiciones. Cambiarlas requiere editar cada edición: nunca se recalculan inscripciones ni acuerdos históricos silenciosamente. La reactivación usa el próximo día correspondiente al patrón semanal.

Cada participante reutiliza una ficha real de `win_customers` y tiene estado, importe acordado y observaciones propios. Confirmar/ausentar/cancelar no cobra ni devuelve dinero automáticamente. El cupo se valida en servidor. Una cancelación conserva pagos y muestra saldo a devolver; no compensa deudas de otros participantes.

Cobrar/Devolver permite efectivo, transferencia o combinación arbitraria, con caja Recepción abierta. Se usa la caja existente para la actividad Eventos, sin escribir en Bar ni Shop. El servidor valida permisos, saldo, importe de devolución y efectivo disponible. Cada cobro/devolución tiene movimiento real y auditoría. Las solicitudes tienen idempotencia por usuario, acción y payload; tras un error de red se reintenta la misma solicitud.

El resultado distingue generado, cobrado, pendiente, saldo a devolver, costos acordados y neto generado. Los costos son devengados acordados; esta primera versión no los paga automáticamente. Confirmar realizada genera una sola fila EVENTO en `win_ops_records` y una ocupación por cancha en `win_ops_resources`. Administración reutiliza esas fuentes: una actividad, varios recursos y cobros únicos con unidad EVENTS. La consulta de resultados por edición está en Eventos; la actividad realizada queda en el consolidado existente.

Las próximas fechas son virtuales, limitadas al período consultado. Se materializan al abrir/editar/inscribir una edición o al congelar el histórico antes de un cambio de serie. Consultar el Calendario no escribe registros ni dinero. Se reutilizan actor/permisos, clientes, hora comercial, bloqueo transaccional, tablas de caja, auditoría y fuentes administrativas. Una plantilla multicancha propia evita crear falsos abonos de clientes o duplicar cobros por cancha.

## Coordinación de archivos compartidos

- `src/pages/Calendario.jsx`: botones y apertura del gestor, conserva cambios actuales de otros módulos.
- `src/demo/{database,schema,rpcRoute}.js`: usa el mismo SQL y contratos que producción.
- `supabase/functions/win-api/index.ts`: despacho aislado `events.*`.
- `supabase/operations/events.sql`: tablas propias; guardas adicionales en reservas, abonos, clases fijas y recursos; envoltorio de `win_calendar_rows`; habilita devengo EVENTO sin caja abierta, sin cobro ficticio.
- `supabase/operations/reports.sql`: clasifica `EVENT_REGISTRATION` como EVENTO; no agrega otra fuente de dinero.

El canal de tareas de Dirección técnica no respondió en este entorno. No se enviaron mensajes ni se realizó publicación. El PR borrador #45 permite revisar estos puntos antes de integrar: https://github.com/peterlema/WIN-PADEL-CRM/pull/45 .

## Validación y límites

- `node scripts/events.test.mjs`: PostgreSQL real en memoria (PGlite), recurrencia virtual, multicancha, conflictos bidireccionales con reservas/abonos/clases fijas, cupo, idempotencia, revisiones, efectivo/transferencia, devoluciones, neto, Administración, edición individual, pausa/reactivación/finalización, congelado histórico, permisos y reaplicación SQL.
- `node scripts/demo-database.test.mjs`: regresión de la base compartida de demostración.
- Compilación Vite.
- Suite Chrome y Safari/WebKit aprobada en GitHub Actions sobre el commit `00488b67ddde71b2a6fabd8736318044e3f6c85d`: crear serie, inscribir, cobrar mixto y cancelar sólo una edición. La ejecución local estuvo bloqueada por `listen EPERM 127.0.0.1:5188`; se verificó en CI: https://github.com/peterlema/WIN-PADEL-CRM/actions/runs/47543029215 .
- Regresión local de reconocimiento de pagos anteriores aprobada (`node scripts/prior-payment.test.mjs`).
- CI general de modo manual falla al comparar `operations/manual-mode.sql` con la migración histórica `20261126205645_win_manual_mode.sql` (byte 2819, línea 33). Ambos archivos están intactos respecto de la base; ese pendiente no se modifica en Eventos.
- Horarios de eventos limitados a la misma fecha civil, desde las 06:00 hasta las 24:00; no hay eventos de madrugada ni que atraviesen medianoche en este MVP.
- La validación de series es conservadora frente a excepciones de abonos/clases fijas; puede rechazar una nueva recurrencia aunque una fecha aislada esté liberada. Debe revisarse antes de ampliar casos operativos de madrugada o calendarios con excepciones complejas.
- Profesores: identificación múltiple y remuneración total acordada. No se distribuye automáticamente el honorario entre profesores ni se agrega control de disponibilidad del profesor entre eventos y Academia.
- Torneos: tipo y agenda preparados; sin cuadros, categorías, partidos ni clasificación deportiva.
- Sin cambios en la independencia de cajas existente; no se resuelve aquí la caja compartida temporal de Shop/Recepción.

## Integración propuesta

1. Revisar guards y contrato de Calendario con Dirección técnica; ejecutar suite visual en entorno habilitado y comprobar excepciones de recurrencia.
2. Volver a verificar `main`, frontend, esquema y `win-api` publicados al integrar.
3. Aplicar `events.sql` después de las operaciones actuales de Calendario (incluido reconocimiento de pagos anteriores). Reaplicar la definición actualizada de `win_admin_ledger` de `reports.sql` para clasificar los cobros EVENTO, sin copiar versiones antiguas de otras funciones.
4. Integrar despacho y errores de `win-api` sobre su versión vigente, conservando autenticación. Publicar frontend en una ventana única coordinada.
5. Probar en demo una Cancha Abierta semanal completa. Recién después cargar la serie real: esta rama no crea eventos, participantes ni movimientos de prueba en producción.

No se aplicaron migraciones ni se desplegaron frontend o Edge Functions. No hay versión publicada de este módulo.
