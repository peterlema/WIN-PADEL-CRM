# EVT-02 — Contrato y coordinación con Diseño

Base verificada: main 1e06a57 (v0.26.7). Rama feat/events-overnight.

## Archivo reservado

No se modifica `src/pages/Calendario.jsx`. Está reservado para el rediseño visual de Diseño. El backend ofrece la ocupación completa y los componentes exclusivos de Eventos muestran la hora y fecha de finalización.

## Cambio mínimo necesario en Calendario

Las filas de evento del endpoint calendar.range son proyecciones de una misma edición; se separan por cancha y fecha civil. Los dos tramos conservan `seriesId` y `sourceDate`, por lo que al abrir cualquiera se llama al gestor de la misma edición. No se deben crear bookings, operaciones, inscripciones o cobros para el tramo de continuación.

Campos añadidos:

| Campo | Significado |
| --- | --- |
| date | Fecha civil del tramo mostrado. |
| businessDate / originDate | Jornada comercial donde empezó la edición; no cambia por medianoche. |
| startsAt / endsAt | Instantes del tramo recortado para el día. |
| eventStartsAt / eventEndsAt | Instantes completos de la única edición. |
| gridStartMinute / gridEndMinute | Minutos civiles del tramo: 21:30–24:00 = 1290–1440; 00:00–01:00 = 0–60. |
| duration | Minutos de ocupación de este tramo. |
| eventDuration | Duración total de la edición. |
| continuation | Indica que el tramo continúa desde el día anterior. |

Diseño debe usar los minutos explícitos para posicionar y bloquear los tramos de evento. `calendarUtils.minutes('00:00')` devuelve 1440 por la convención comercial de otros módulos y no sirve para posicionar una continuación a las 00:00 civiles. La grilla del día/semana debe mostrar la franja 00:00 cuando tenga continuaciones; no alcanza con extender sólo GRID_CLOSE_MIN.

Etiquetar el segundo tramo como continuación e indicar fecha de origen y rango completo. El primer tramo termina visualmente en 24:00; el siguiente empieza en 00:00. Un final exactamente a las 00:00 no genera un tramo vacío.

No contar los tramos como actividades económicas separadas. Para un conteo por edición usar seriesId/sourceDate; para ocupación usar cada cancha/tramo. Conservar `open(b)` delegando a EventsDesk con seriesId/sourceDate.

En las acciones de crear una reserva/clase desde una celda civil anterior a 06:00, convertir a la jornada comercial anterior antes de llamar a los endpoints existentes. Esto es una adaptación visual de la selección: no cambiar la conversión compartida del backend ni sus cálculos financieros.

## Estado de coordinación

Se solicitó identificar el chat de Diseño para remitir este contrato. No se presupone una aprobación ni se modifica el archivo reservado. La visualización integrada del Calendario queda pendiente hasta que Diseño adopte el contrato y se pruebe el conjunto. Las pruebas del backend verifican los dos días y la disponibilidad; las pruebas de navegador de esta rama cubren únicamente el gestor de Eventos y su DTO, no afirman que el Calendario actual ya posicione bien las continuaciones.
