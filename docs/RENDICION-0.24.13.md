# Rendición e historial de clases — v0.24.13

- Efectivo y transferencia al comienzo del formulario.
- Pendientes por jornada, saldo a favor y deuda neta separados.
- Aplicación explícita de importes a fechas, con pagos parciales y excedentes.
- Historial por profesor y mes, agrupado por fecha y cantidad de alumnos, con horarios, importes y rendiciones aplicadas.
- Acciones de la rendición visibles en pantallas de celular.

Validación aislada: cobro mixto y parcial, excedente, aplicación de crédito, devolución separada, centavos, idempotencia y fechas de actividad/cobro. Circuito de historial, borrador descartable y guardado mixto aprobado en Chromium, WebKit y Chromium móvil. Compilación, formato monetario y conciliación aprobados. Sin migraciones, cambios de permisos ni modificaciones a dinero, inventario o movimientos históricos reales.
