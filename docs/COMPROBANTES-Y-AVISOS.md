# Comprobantes y avisos pendientes

## Causa verificada

Base: main `bb48464`, v0.26.4. La marca de envío usa `win_receipt_sharing` y `win_receipt_state`; los avisos antiguos usan `win_ops_receipts.verified` y `win_ops_notices`. `win_receipt_mark` actualizaba la primera marca sin resolver el aviso. La acción antigua `ops.control/receipt` hacía el recorrido contrario y exigía una referencia.

En la consulta de producción del 05/12/2026 se encontraron ocho avisos de comprobantes pendientes con `sent=true`. El índice único existente de `(source_type,source_id)` ya impide duplicar avisos del mismo cobro. No se modificaron datos de producción durante la preparación.

## Cambio

Todas las pantallas leen el mismo estado de envío, asociado a `movement_id`. `calendar.receipt.set` conserva sus permisos, requestId, revisión y auditoría. Ahora sincroniza el aviso dentro de la misma transacción: enviado lo resuelve; no enviado reabre el mismo aviso. Las referencias y sus importes se conservan como información histórica independiente.

Avisos muestra cliente o concepto, importe efectivo, cancha, fecha y hora cuando el cobro tiene esos vínculos. Usa el componente compartido de marca de envío, sin referencia manual ni confirmación adicional. Historial recarga tanto sus movimientos como los avisos después de la marca. Calendario continúa usando el mismo servicio.

La acción antigua `ops.control/receipt` también pasa por la marca canónica y funciona sin referencia; esto mantiene compatibles clientes anteriores. Se registran automáticamente usuario, fecha, hora y cobro. La sincronización del aviso agrega su propia auditoría antes/después. No se modifican importes, movimientos, referencias, inventario, cajas ni definiciones del ledger.

## Conciliación histórica

Migración: `20261205162126_win_receipt_notice_consistency.sql`, idéntica a `supabase/operations/receipt-notices.sql`.

- Resuelve únicamente avisos abiertos de transferencias vigentes ya marcadas como enviadas.
- Para registros sin ninguna marca explícita, sólo recupera una confirmación antigua si existe auditoría `OPS_RECEIPT` y sus referencias están completamente verificadas. Conserva el usuario y momento de esa evidencia y agrega auditoría de conciliación.
- Una marca explícita `sent=false` tiene prioridad. Una referencia aislada o parcialmente verificada no prueba envío y no se convierte automáticamente.
- No borra avisos ni auditorías. Reaplicar no duplica resoluciones ni comprobantes.

## Verificación

La suite `scripts/receipt-notices.test.mjs` reproduce los dos circuitos de v0.26.4, prueba conciliación y repetición de la migración, pendientes auténticos, envío sin referencia, sincronización Calendario/Historial/Avisos, reapertura, idempotencia, permisos como service_role y conservación exacta de datos financieros, turnos, referencias e inventario.

Regresiones: receipt-sharing, payment-adjustments, daily-reconciliation, calendar-reception-stabilization y prior-payment. Compilación Vite. El workflow `Comprobantes y avisos sincronizados` incluye el recorrido de demo en Chrome; su resultado del último commit determina el estado final de validación. La ejecución local del navegador estuvo bloqueada por el arranque de Chrome en el entorno restringido; se utiliza CI para esa comprobación.

## Coordinación e integración

Rama independiente `fix/receipt-notice-consistency`, basada en main bb48464. Propuesta de paquete v0.26.5; Dirección Técnica debe fijar la versión consolidada.

Coincide con trabajos pendientes, incluido PR #42, en `src/pages/OperationalReception.jsx`, `src/demo/schema.js`, `src/demo/database.js` y versión del paquete. Conservar ambas funcionalidades al integrar. La migración cambia solamente la rama receipt de `win_ops_control`, agrega sincronización en `win_receipt_mark` y contexto en `win_ops_overview`; preserva las demás acciones y cálculos.

No integrar ni publicar ni aplicar en producción como parte de esta preparación. Tras autorización de Dirección Técnica: revisar main/CI, respaldar funciones afectadas y filas de marcas/avisos/auditoría, aplicar únicamente la migración indicada y verificar los ocho casos previstos con una nueva consulta de preflight. Confirmar conservación de filas financieras y pendientes auténticos; integrar y publicar el frontend. No requiere un cambio de win-api porque se reutilizan sus rutas.

Recuperación: volver primero al frontend anterior; restaurar las definiciones previas de las tres funciones modificadas y retirar las dos auxiliares si corresponde. No borrar auditorías ni comprobantes reales. Las resoluciones históricas deben revertirse sólo desde su instantánea auditada, nunca mediante una reapertura masiva que ignore marcas posteriores de los usuarios.
