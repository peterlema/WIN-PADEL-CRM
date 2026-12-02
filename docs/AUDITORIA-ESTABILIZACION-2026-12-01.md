# Auditoría funcional y estabilización

Base revisada: `5e2c978` (v0.24.4). Se conservaron las actualizaciones de
comprobantes compartidos y total acordado en pagos mixtos incorporadas durante
la revisión, y autonomía operativa de Recepción, hasta `99986505` (v0.24.7).

## Errores reproducidos y correcciones

- Los cobros de Calendario tenían fecha de actividad vacía en Administración y
  en la exportación. La vista ahora toma la fecha de la reserva o de la
  ocurrencia, conservando la jornada original de cobro.
- El historial mostraba fecha y horario del cobro de una reserva, pero omitía
  su cancha. Se incorpora `activityCourts` sin modificar el movimiento.
- El detalle de Calendario mostraba un error de permisos del Bar a Recepción
  sin acceso al Bar. Esa sección se oculta ante una denegación explícita;
  otros errores de consulta se siguen mostrando.

- Al probar la pantalla publicada, “Otros ingresos” heredaba la categoría de
  gastos “Artículos de limpieza”. Se limita la categoría inicial de gastos a
  su formulario; la regresión verifica historial y asiento resultantes.

## Paridad del asiento diario

El CSV de movimientos existente se conserva y ahora incluye un identificador
de origen también para movimientos nativos. La comparación con
`WIN GESTIÓN DESARROLLO/Código.gs`, funciones `winDailyPack_` y
`adminGenerarAsientosCore_`, confirmó que faltaba el asiento agrupado con
control de jornada y versiones de exportación.

En Administración → Control y herramientas se agregó el asiento diario de
Recepción, reutilizando `win_admin_ledger`, `win_ops_day`, auditoría y el
exportador XLSX. Agrupa por tipo, unidad, categoría, profesor/subcategoría y
medio. Separa retiros y excluye Caja Bar. Conserva un detalle con IDs y ambas
fechas para conciliación. Generar exige turnos cerrados, jornada conciliada y
ausencia de correcciones financieras pendientes. Repetir una versión no crea
otra generación; cambiarla exige revisión de lo ya pegado en Excel. Una
consulta obsoleta se rechaza antes de generar.

## Evidencia

- Suites aisladas de calendario, precios, roles, idempotencia, superposiciones,
  abonos/notas/ausencias/lista de espera, clases recurrentes, Caja, rendiciones,
  Administración, Bar, costos, compras, cuentas privadas y exportación XLSX.
- Regresión adicional `scripts/daily-reconciliation.test.mjs`: pila final como
  `service_role`, reserva futura cobrada hoy con efectivo y transferencia,
  dos fechas, coincidencia entre módulos, gastos/retiros, Caja Bar separada,
  turnos cerrados, correcciones pendientes, conciliación, generación,
  reintento, nueva versión y rechazo de consulta obsoleta. Compara pagos,
  movimientos y stock antes/después de exportar.
- Compilación de producción y nueve pruebas Python de importadores existentes
  ejecutadas localmente. No se ejecutó ninguna importación en producción.
- Demo publicada v0.24.4: reserva creada y cobrada desde la pantalla como
  Recepción; $100.000 base, $90.000 efectivo, saldo cero, un único movimiento
  en Caja y autor Recepción.

## Producción: consultas sin alterar datos

Al inicio: tres usuarios RECEPTION activos, cero movimientos de Caja
Recepción, 47 pedidos del Bar por $257.000 y 41 cobros por $239.000;
pendiente $18.000. Los cobros coinciden con Caja Bar y Administración.
No se encontraron sobrecobros, salidas duplicadas por venta ni stock negativo.
La compra existente de $822.800 y los 67 movimientos de stock se conservaron.

La migración aplicada `20261202000441` verifica dentro de la misma transacción
que ninguna fila de 18 tablas operativas protegidas cambie. No modifica
cuentas de usuario ni permisos de empleados. Se respaldaron las definiciones
anteriores y win-api v32 antes de desplegar v33. Los controles de seguridad,
rendimiento y salud no devolvieron advertencias tras aplicar la corrección.

La demo publicada v0.24.8 también completó ingreso → cierre sin diferencias →
conciliación → asiento → descarga. Se verificó el XLSX descargado: ZIP/CRC
válidos e importe numérico exacto de $1.500. La corrección de categoría de
formulario se publica en v0.24.9.

## Límites de validación

La cuenta bancaria real del Bar sigue vacía. El formulario y las transferencias
se probaron con datos aislados; no se cargó una cuenta inventada. Los precios
especiales de empleados siguen desactivados en producción.

No había pagos de cancha reales para contrastar un cierre completo de
Recepción en producción. Las pruebas aisladas y la demo no constituyen una
validación del primer turno real. No se repitió la limpieza de importaciones
ni se reinició caja, inventario o historial.
