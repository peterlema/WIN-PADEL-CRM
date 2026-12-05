# EVT-02 — Eventos que atraviesan medianoche

Base inicial: main `1e06a57`, WIN Gestión v0.26.7. Durante el trabajo main avanzó a `3fe6efc` (v0.26.8); esa base se incorporó conservando íntegro el rediseño. Rama independiente `feat/events-overnight`. Candidata de desarrollo `0.26.9-events.0`; no implica publicación ni decisión de versión final.

## Verificación y causa

Se revisaron el módulo de Eventos integrado, sus funciones aplicadas y la configuración publicada de horarios (07:00–01:00 comercial). La validación de Eventos rechazaba fin después de 24:00. Varias comparaciones de ocupación dependían sólo de hora/día de semana y omitían el cambio de fecha.

Ya existían series semanales sin vencimiento, materialización por edición, participantes, cobros mixtos, devoluciones, pausas, cancelaciones y actividad económica única. Se reutilizan. No se cambian tablas de dinero, cálculos financieros, win-api ni sus rutas.

## Implementación

- Retira únicamente la prohibición de finalizar después de medianoche; conserva duración máxima de 720 minutos, intervalos de 15 minutos, inicio comercial desde 06:00, validación de canchas, responsables, cupos y acuerdos existentes.
- Compara reglas semanales como intervalos de fechas/horas, incluidas jornadas vecinas, con extremos semiabiertos: terminar a la 01:00 permite comenzar otra ocupación a esa hora.
- Aplica la misma protección en ambos sentidos: crear un evento ante reservas/clases/abonos existentes y crear éstos ante un evento. Conserva las excepciones/cancelaciones materializadas y el bloqueo transaccional compartido para evitar carreras.
- Las recurrencias no se materializan hasta una fecha artificial. La búsqueda avanza sólo por excepciones almacenadas cuando es necesario.
- Proyecta ocupación por cancha y día civil; los tramos comparten seriesId/sourceDate y no crean una segunda edición, inscripción, operación ni cobro.
- Mantiene e.date como jornada comercial de la edición. Los cobros conservan su momento y caja real; las proyecciones no afectan reportes.
- El gestor exclusivo de Eventos muestra inicio, final y fecha del día siguiente en formulario, listado y detalle. Conserva guardado/cierre, descarte, revisión e idempotencia existentes.

## Archivos afectados

- Backend: `supabase/operations/events-overnight.sql` y su migración versionada.
- Gestor exclusivo: `src/components/EventsDesk.jsx` y `src/eventSchedule.js`.
- Demo: `src/demo/schema.js`, `src/demo/database.js`.
- Pruebas: `scripts/events.test.mjs`, `scripts/events-overnight.test.mjs`, `scripts/browser/events-overnight.spec.js`, `playwright.events-overnight.config.js`, `.github/workflows/events-overnight.yml`.
- Manifiestos: `package.json`, `package-lock.json` (candidata sin publicar).
- Documentación: este informe, contrato del Calendario y mensaje para W Diseño.

`src/pages/Calendario.jsx` y `src/components/CalendarGrid.jsx` son idénticos a main 3fe6efc; sólo se incorporaron los cambios publicados de esa base, sin modificaciones propias de EVT-02.

## Migración

`20261205215733_win_events_overnight.sql`, idéntica a `supabase/operations/events-overnight.sql`. Define dos auxiliares de Eventos y actualiza validación, comprobación, guard de disponibilidad y proyección. No escribe filas operativas o financieras al instalarse. Puede repetirse sin cambiar datos. Demo incluye el parche después del módulo existente.

No aplicada en producción. Una reversión de frontend no debe restaurar la antigua protección de disponibilidad si ya existen eventos nocturnos reales; conservar la protección nueva mientras se corrige la presentación. No borrar ediciones o cobros para volver al comportamiento previo.

## Pruebas

La suite de EVT-02 comprueba 21:30–00:30 y 21:30–01:00, dos canchas/días, 768 comparaciones contra intervalos reales, semana indefinida a 700 días, bloqueo de reservas/clases/abonos y clases fijas, conflicto inverso, extremos contiguos, cambio de año, una edición/participante, cobro mixto idempotente, reportes por origen, reprogramación, cancelación, devolución y realización con una sola operación y sin cobros ficticios. Comprueba reaplicación y permisos privados.

La regresión de Eventos conserva la secuencia histórica de migración y aplica EVT-02 después de su base. El workflow EVT-02 ejecuta además disponibilidad/abonos, traslados, autonomía de Recepción, pagos, caja/conciliación, compilación y navegador del gestor de Eventos. Incluye PostgreSQL 17 independiente en CI; el arranque local nativo no fue posible por la restricción de memoria compartida del entorno.

El navegador valida horarios completos y una serie/edición sin pagos generados. No afirma que la grilla actual ya posicione las continuaciones: ver el bloqueo siguiente.

## Pendiente real y coordinación

`Calendario.jsx` permanece intacto y reservado para Diseño. [Contrato para Diseño](EVT-02-CALENDARIO-CONTRATO.md) detalla los campos y el cambio mínimo: usar minutos civiles explícitos en los tramos de evento, mostrar una banda de madrugada por cancha en Día/Semana, conservar ocupada toda la franja comercial de origen y abrir la misma edición desde ambas fechas. La grilla actual utiliza minutos comerciales y colocaría el tramo 00:00 al pie del día siguiente; aplicar únicamente el backend no completa el resultado visual.

**No listo para publicar aisladamente.** Falta coordinar y validar el renderizado de Día/Semana con Diseño. No integrar a main, migrar producción ni publicar desde esta rama. Revisar también la carga de demo con otros trabajos que agreguen archivos a schema.js/database.js. El cierre requiere comprobar el conjunto sobre la última base de Diseño y confirmar que no se duplican las actividades económicas ni sus contadores.
