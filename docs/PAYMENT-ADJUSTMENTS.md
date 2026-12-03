# Correcciones y devoluciones — v0.25.1

Calendario e historial de Recepción incluyen «Corregir pago / Devolver». Permite corregir medio e importe, anular un registro erróneo, registrar una devolución real y ajustar el precio acordado de una fecha. El cierre con X descarta el borrador.

Se conservan los movimientos originales; la corrección queda auditada con autor, fecha y motivo. Los reportes y saldos usan el valor efectivo. Una devolución real genera un egreso en Caja Recepción abierta y exige saldo disponible; las anulaciones por error no simulan devolución de dinero. Los cierres anteriores no se reescriben.

Los abonos cuyo pago se trasladó por ausencia muestran la fecha efectiva a ajustar. La solicitud tiene identificación única y consulta de resultado para evitar duplicados ante cortes de conexión. Bar y ventas nativas Shop mantienen sus circuitos propios; no se altera inventario desde este formulario.

## Verificación

`node scripts/payment-adjustments.test.mjs` usa la migración definitiva, comprueba coincidencia con el SQL de desarrollo y valida medios, importes, descuentos, devoluciones, anulaciones, reintentos, permisos, auditoría, caja cerrada, abonos trasladados y protección de ventas Shop. La variable PAYMENT_TEST_DATABASE_URL permite ejecutar sobre PostgreSQL aislado. Actions ejecuta además el circuito de pantalla en Chrome y WebKit.

Regresiones locales aprobadas: conciliación diaria, cobros mixtos, demo, Shop y movimiento de calendario. Compilación aprobada. PR de continuidad: https://github.com/peterlema/WIN-PADEL-CRM/pull/33.

## Instalación verificada

Migración aplicada en Supabase: `20261203013237_win_payment_adjustments.sql`. `win-api` versión 36 conserva los demás archivos y la autenticación previa. RLS activa, ejecución exclusiva de service_role, despacho y reportes verificados. Se conservaron los registros originales y no se cargaron movimientos de prueba en producción. Publicación web pendiente del resultado de navegadores.
