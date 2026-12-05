# Recepción — comprobantes y movimientos

Base verificada: main y web v0.26.4 · `bb48464`, 05/12/2026.
Candidata: v0.26.7; se reserva este número para no colisionar con #42 y #43.

## Causa y corrección

`calendar.receipt.set` guardaba el envío en `win_receipt_sharing`, mientras Avisos
usaba `win_ops_receipts` y `win_ops_notices` sin sincronizar esas marcas. Por lectura
se confirmaron los tres casos reportados y ocho avisos abiertos con marca de envío.
No se versionan nombres ni identificadores de clientes reales.

Se conserva `win_receipt_state` como lectura común y `win_receipt_mark` como
escritura autorizada, con revisión vigente, solicitud idempotente, autor y fecha.
Se reutiliza sin duplicar el sincronizador de avisos del PR #44. La migración adicional amplía el contexto visual y adapta los avisos a correcciones existentes.
El control anterior de Recepción delega al mismo marcador sin exigir referencia.
La recuperación de una marca antigua requiere evidencia auditada de envío según #44; una referencia sola, incluso completa, no acredita envío. Las referencias parciales permanecen pendientes. Una marca explícita tiene prioridad sobre las referencias.
Las correcciones existentes de medio o anulación ajustan la aplicabilidad del
comprobante sin modificar su movimiento financiero original.

## Historial

Hora del cobro, cliente e importe grandes; actividad/fecha/horario/cancha separados
de la hora de registro. Responsable secundario, medios identificados, enviados
verdes y pendientes naranjas. Efectivo sin comprobante; en mixtos sólo la parte
transferida tiene comprobante. Los movimientos separados de un mismo cobro mixto
conservan sus IDs y muestran qué parte representan; no se duplican ni fusionan
asientos. Filtros rápidos, búsqueda por cliente y fecha visibles; filtros avanzados
plegables. Se conserva el detalle, las correcciones, devoluciones y auditoría.

Los filtros nuevos se aplican en SQL antes de contar/paginar. Las pantallas y otras
pestañas reciben una notificación sin datos sensibles y recargan el estado servidor.

## Pruebas y operación

`scripts/receipt-notice-history.test.mjs` reproduce la inconsistencia anterior y
verifica conciliación, repetición sin duplicados, marca/reversión, control sin
referencia, permisos, revisión obsoleta, referencias parciales, correcciones y
filtros mixtos/pendientes. Compara movimientos, pagos, registros, ledger y stock
antes/después de cambios de comprobantes. La suite anterior de comprobantes y las
correcciones de pagos también deben pasar.

`playwright.reception-history.config.js`: Chrome y Safari-WebKit en demo aislada,
1280×800; prueba visual, filtros, detalle, resolución desde Avisos, cambio desde
Calendario, error/reintento y ausencia de comprobantes en efectivo. Produce captura.
El servidor local está bloqueado por `listen EPERM`; usar el CI agregado.

## Integración con Dirección Técnica

- Reparación independiente de datos: `supabase/operations/reconcile-sent-receipt-notices.sql`.
  Sólo concilia avisos abiertos cuyo movimiento ya tiene marca explícita enviada.
  Conserva referencias/importes y la marca original; registra antes/después, fuente
  de evidencia y verifica hashes del movimiento y pago sin alteraciones. Repetible.
- Corrección permanente: integrar primero #44 y aplicar su migración
  `20261205162126_win_receipt_notice_consistency.sql`; después aplicar
  `20261205162229_win_receipt_notice_history.sql` y publicar frontend. No requiere
  un nuevo contrato ni despliegue de win-api: el despacho existente acepta las
  mismas acciones y parámetros de consulta.
- La migración verifica la definición de Historial observada en producción/demo y
  aborta ante una base concurrente diferente. Coordinar `OperationalReception.jsx`
  con #42, `Calendario.jsx` con #41 y el empaquetado de demo/versión con #43. Conservar
  el editor de clases anteriores y las mejoras de guardado de esos trabajos.
- No modificar migraciones históricas, importes, saldos, medios ni cajas para
  integrar. El acceso directo a conversaciones de Dirección Técnica falló; dejar
  la coordinación documentada en el PR. La candidata no está publicada.

Recuperación: el rollback de frontend no modifica datos. La reparación histórica ya concilió ocho avisos explícitamente enviados, con cero inconsistencias abiertas y hashes financieros idénticos. Los cambios de estado
mantienen auditoría anterior/posterior y la marca original. No restaurar avisos
obsoletos ni revertir transacciones financieras como rollback de esta mejora.
