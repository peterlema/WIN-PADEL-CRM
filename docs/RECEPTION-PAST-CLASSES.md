# Recepción: corrección directa de clases anteriores

Base: main bb48464 (publicado como v0.26.4). Rama fix/reception-past-classes. Versión propuesta: v0.26.5.

## Resultado

Los historiales de clases de Recepción y Rendición ofrecen «Editar clase»: asistentes e importes acordados se corrigen directamente, con motivo, sin esperar aprobación administrativa y sin anular/recargar la clase. El editor completo del Calendario sigue permitiendo modificar fecha, horario, cancha, profesor, tipo y participantes de las clases vinculadas, incluidas fechas anteriores. Para clases antiguas sin vínculo a Calendario se habilita el editor directo de asistentes/importes desde la tarjeta del calendario, sin convertir ni duplicar registros. La edición de horario/profesor de ese circuito antiguo no se amplía en este cambio.

El pendiente por jornada se calcula desde la actividad corregida y las imputaciones reales conservadas. Una reducción puede dejar una jornada con diferencia negativa a favor del profesor; no se fabrica una devolución ni se libera crédito mediante un cobro nuevo. Se utiliza el flujo existente de aplicación de diferencias por jornada. Los cobros reales y las imputaciones no se reescriben.

La vista de Rendición recarga el saldo al corregir desde su historial. Guardar y cerrar cierra el editor; X/Cancelar descartan; los errores conservan los datos. La revisión de clase y booking se verifica en el servidor. Los reintentos son idempotentes. Las funciones quedan accesibles sólo al service_role con sesión y permisos operativos verificados; anon/authenticated no reciben acceso directo.

## Base de datos

Migración única: `20261204235003_win_reception_class_correction.sql`, idéntica a `supabase/operations/class-correction.sql`.

Agrega `win_class_correction` y despacho para `ops.class.get`, `ops.class.quote`, `ops.class.correct`. No modifica datos al aplicarse. Las consultas de preflight comprobaron que el despacho actual tiene un único punto de inserción. En la producción consultada había cero clases activas sin booking y cero clases activas con cobros incorporados. No se crearon datos de prueba en producción.

Cada corrección guarda autor, fecha, motivo, operación antes/después y saldo antes/después en win_cash_audit. El camino de Calendario conserva también su auditoría propia.

## Validación

Ocho suites SQL/PGlite: class-correction, reception-autonomy, calendar-attendance-save, settlement-workbench, class-settlement, payment-adjustments, calendar-reception-stabilization y prior-payment. Compilación Vite.

La suite específica prueba caja cerrada, otro autor, rendición completa, aumento/reducción de asistentes, deuda/saldo a favor, preservación exacta de cajas/pagos/imputaciones/stock, edición completa desde Calendario, clase antigua sin booking, revisión obsoleta, idempotencia, valores inválidos, permisos y auditoría.

Prueba de navegador: Recepción abre la clase de ayer desde Rendición, descarta cambios con X, corrige alumnos y comprueba historial/saldo/cobro original. La evidencia y resultado final se consultan en el workflow «Corrección directa de clases anteriores» de esta rama.

## Publicación

No aplicada en producción durante la preparación. No integrado a main.

1. Confirmar que main y la rama siguen en los commits revisados y que CI del último commit está aprobado. Resolver cualquier actualización concurrente antes de publicar.
2. Con autorización de publicación, conservar copia recuperable de la definición de win_ops_api y el inventario de funciones/permisos. Conservar el frontend v0.26.4 como retorno.
3. Aplicar únicamente la migración indicada. Comprobar grants, despacho, ausencia de cambios en registros y lectura de una clase existente; no efectuar correcciones ficticias.
4. Integrar la rama validada y publicar el frontend v0.26.5. win-api existente ya acepta las acciones ops.*: no requiere cambios ni despliegue de Edge Function.
5. Comprobar versión, acceso con Recepción, editor y consulta de saldo. La primera corrección real debe corresponder a una necesidad operativa verificada.

## Recuperación

Volver primero al frontend anterior. Restaurar la definición previa de win_ops_api y retirar win_class_correction, conservando toda la información y auditorías. No revertir automáticamente correcciones reales realizadas por usuarios: si hay una corrección incorrecta, corregir la clase mediante una operación auditada. No eliminar migraciones aplicadas ni movimientos reales para hacer coincidir saldos.
