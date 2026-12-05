# Reservas y Abonos — vigencia efectiva y detalle de conflictos

Base: `main` bb48464, publicada y verificada por navegador como v0.26.4.
Candidata: v0.26.6 (v0.26.5 está propuesta en el PR #42; coordinar numeración al integrar).

## Causa comprobada

La prevalidación de `win_calendar_before_stabilization` comparaba el día de la
semana, los minutos y `ends_on >= fecha inicial`, sin descartar un intervalo
`ends_on < starts_on`. El trigger `win_calendar_series_guard` descartaba la serie
nueva vacía, pero no las series existentes vacías. También podía dar conflicto
cuando dos rangos se tocaban sin contener una ocurrencia semanal común.

La consulta de producción del 05/12/2026 encontró una serie del 11/12/2026 al
10/12/2026 y su ocurrencia cancelada. La prevalidación antigua la contaba para
el viernes 04/12, C2, 15:30–17:00. No había reservas confirmadas, series con
vigencia efectiva ni clases fijas que se superpusieran a esa recurrencia.
Los datos identificatorios se omiten de este documento y de los fixtures.

## Corrección

- El alta delega su conflicto al trigger, bajo el bloqueo transaccional existente.
- Un único cálculo busca la primera ocupación efectiva: reservas confirmadas,
  abonos y consulta de clases fijas. Usa ambos extremos del intervalo y el primer
  día semanal común. No usa un horizonte artificial para series indefinidas.
- Salteos y ocurrencias materializadas sustituyen la proyección de su fecha.
  Los desplazamientos, cancelaciones y cambios de duración conservan el resto
  de la recurrencia; la ocupación real materializada sigue protegiéndose.
- El error conserva los códigos existentes y agrega detalle estructurado con
  actividad, fecha, cancha y horario. El adaptador de API y la demo muestran
  esos datos con fecha argentina; errores de servidores anteriores conservan
  el mensaje genérico.
- Las reservas puntuales reciben detalle antes de la restricción de exclusión;
  los controles de otras clases de actividad permanecen intactos.

La migración sólo modifica funciones. No actualiza ni elimina filas de reservas,
clientes, pagos, auditorías, inventario o movimientos financieros. No modifica
funciones de Academia, Caja ni Bar, permisos de usuarios ni reglas contables.
La función auxiliar es `SECURITY INVOKER`, con `search_path` vacío y ejecución
revocada a público, anon y authenticated.

## Validación

`npm run test:abono-conflicts` reproduce primero el fallo sin el parche y luego
comprueba el caso reportado, aplicación repetida, conflictos actuales/futuros,
reservas puntuales lejanas, fines de serie, intervalos contiguos, otras canchas
y días, salteos, ocurrencias movidas/canceladas, rangos sin día semanal efectivo,
clases fijas, escritura directa y formato del error de API/demo. Compara pagos,
caja, Bar e inventario antes/después y verifica permisos de la función auxiliar.

Pasaron localmente las suites de conflictos, demo completa, estabilización de
Recepción, asistencia/guardado, movimientos SQL de Calendario, utilidades de
movimientos y compilación de producción. Un intento de servidor local de
previsualización fue rechazado por el entorno (`listen EPERM`); no se afirma
una prueba visual local del formulario. La web productiva se consultó por
lectura para verificar su versión. CI agrega la prueba en PostgreSQL 17.

## Integración y publicación — Dirección técnica

1. Revisar este PR con el #42. Comparten `src/demo/schema.js`,
   `src/demo/database.js` y archivos de versión. Conservar ambas incorporaciones
   a la demo; no sobrescribir las funciones de corrección de clases.
2. Ejecutar CI y verificar paridad entre el SQL operativo y la migración
   `20261205161450_win_abono_effective_conflicts.sql`.
3. Guardar las definiciones actuales de `win_calendar_before_stabilization`,
   `win_calendar_series_guard` y `win_calendar_booking_guard`, además de los
   artefactos previos de web y Edge Function.
4. Aplicar la migración transaccional con el mecanismo habitual. Los parches
   verifican marcadores conocidos y abortan si el código no coincide.
5. Publicar `win-api` desde la base integrada para actualizar `calendar.ts`.
   Desplegar la web para incorporar la demo y la versión. Una publicación web
   sola no corrige la base ni actualiza los errores del servidor.
6. Confirmar por lectura las funciones activas y la versión web. Repetir la
   consulta de disponibilidad del caso reportado antes de que Recepción vuelva
   a guardar; no crear reservas de prueba ni duplicar el abono real.
7. Verificar el detalle de un conflicto verdadero en demo y registrar commits,
   migración y versión de Edge efectivamente publicados.

La comunicación directa con el chat de Dirección técnica falló en las herramientas
de conversaciones durante la preparación. El PR deja el alcance y la secuencia
de publicación disponibles para revisión. No se aplicó esta migración en producción.

## Recuperación

Restaurar transaccionalmente las tres funciones guardadas y los artefactos de
Edge/web anteriores. No borrar reservas creadas después de la publicación ni
reparar series históricas. La auxiliar puede permanecer privada sin ser invocada.
