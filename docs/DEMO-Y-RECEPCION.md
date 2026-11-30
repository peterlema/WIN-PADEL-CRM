# Demo y Recepción · v0.23.0

Referencia: copia backup/win-gestion-desarrollo-2026-11-23 y pantalla de Apps Script observada el 30/11/2026. El despliegue no muestra una versión verificable; no se presume V4.16. Su proyecto y planilla permanecen intactos.

Se recuperan los nueve accesos de Recepción. Reserva, abono y clase abren el formulario actual del Calendario para conservar una sola actividad y un solo cobro. Se conservan las cajas, indicadores, desglose por profesor y alumnos, rendiciones, avisos, conciliaciones, correcciones financieras, historial, auditoría, Bar independiente, stock, compras, cuentas privadas, permisos y reportes.

Se agregan períodos rápidos y mes seleccionable en el historial; consulta de clases y rendiciones por fecha de actividad con fecha real de cobro separada y exportación XLSX; solicitudes auditadas de corrección de clases y cobros omitidos. ADMIN decide las correcciones, verificando cambios concurrentes. Un cobro omitido se resuelve con un movimiento real coincidente; la solicitud nunca crea dinero ni reescribe una caja cerrada.

Las consultas usan sólo datos nativos. No reactivan importaciones ni históricos.

Acceso demo: #/demo/caja o Probar sin guardar · Demo al ingresar. Desde una sesión real: Probar demo.

La demo ejecuta los mismos componentes y SQL en PostgreSQL/PGlite en memoria en el navegador. Sin conexiones a Supabase, CDN ni base real. No persiste operaciones ni borradores. El motor se sirve desde la propia aplicación.

Perfiles Administración, Recepción y Bar. Cambiar perfil conserva las pruebas de la pestaña y respeta permisos. Recargar o Reiniciar demo descarta todas las pruebas. Salir conserva la sesión real anterior. Cajas, productos, existencias, importes y personas son ejemplos.

Pruebas SQL en memoria y Chrome/WebKit a 1280×800: cajas independientes, reservas, abonos, clases, rendición parcial, cuentas privadas, pagos, stock, idempotencia, decisiones, reinicio, transporte externo bloqueado y sesión real intacta. Cero operaciones de prueba en producción.
