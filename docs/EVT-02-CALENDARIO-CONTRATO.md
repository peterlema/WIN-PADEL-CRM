# EVT-02 — Contrato y coordinación con Diseño

Base inicial verificada: main 1e06a57 (v0.26.7). Se incorporó posteriormente main 3fe6efc (v0.26.8), publicado durante el trabajo. Rama feat/events-overnight.

## Archivo reservado

No se modifica `src/pages/Calendario.jsx`. Está reservado para el rediseño visual de Diseño. El backend ofrece la ocupación completa y los componentes exclusivos de Eventos muestran la hora y fecha de finalización.

En v0.26.8 Diseño extrajo la grilla a `src/components/CalendarGrid.jsx`. Ese componente también se conserva íntegro. El adaptador de minutos y límites debe coordinarse allí; `Calendario.jsx` sigue reservado.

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

Diseño debe usar los minutos explícitos para la continuación: `calendarUtils.minutes('00:00')` devuelve 1440 por convención comercial y la colocaría al final del día incorrecto.

La grilla sigue siendo comercial (07:00 hasta 01:00 del día siguiente). **No cambiar simplemente su inicio a 00:00 manteniendo un cierre 25:00:** se repetirían horas y podrían aparecer celdas falsamente libres. La adaptación mínima recomendada es una banda de «Madrugada de esta fecha» por cancha, dentro de CalendarGrid y también en Semana:

1. Separar las filas `event && continuation` del cuerpo comercial habitual y mostrarlas en esa banda usando gridStartMinute/gridEndMinute (minutos civiles 0–60 en el caso 01:00). No ofrecer creación de actividades sobre esos tramos ocupados.
2. En el cuerpo de la jornada de origen, usar eventDuration/eventEndsAt para mantener ocupada y visible toda la franja comercial 21:30–01:00. No usar sólo duration=150 para calcular celdas libres después de las 24:00: el evento sigue ocupando hasta la 01:00. La altura máxima debe cubrir su final real si supera GRID_CLOSE_MIN.
3. Mostrar la continuación como proyección de la misma actividad: «Continúa desde [fecha de origen] · hasta 01:00». El cuerpo de origen debe indicar el rango completo «21:30–01:00 (+1 día)».
4. Ambos accesos usan onOpen con seriesId/sourceDate. No crear una edición, booking, participante, ingreso ni cobro para la banda. No habilitar arrastre genérico de estas proyecciones readOnly.
5. No contar los tramos como actividades económicas separadas. Si el encabezado cuenta ediciones, deduplicar por seriesId/sourceDate; la ocupación sigue siendo por cancha.

Una alternativa es convertir toda la grilla a coordenadas civiles, pero requeriría proyectar también reservas/clases y adaptar selección/traslado antes de 06:00. Eso excede el cambio mínimo de EVT-02 y no debe hacerse parcialmente.

El DTO permite cualquiera de los dos renderizados. La banda conserva el funcionamiento comercial de los otros módulos y no exige tocar los cálculos financieros. Si Diseño elige convertir celdas civiles anteriores a 06:00 en acciones de creación, debe traducirlas a la jornada comercial anterior antes de invocar los endpoints existentes.

## Estado de coordinación

Pedro identificó el chat **W Diseño**, dentro de WIN CRM. La herramienta de comunicación entre chats no respondió; se preparó `EVT-02-MENSAJE-W-DISENO.md` para trasladarlo manualmente. No se presupone una aprobación ni se modifica el archivo reservado. La visualización integrada del Calendario queda pendiente hasta que Diseño adopte el contrato y se pruebe el conjunto. Las pruebas del backend verifican los dos días y la disponibilidad; las pruebas de navegador de esta rama cubren únicamente el gestor de Eventos y su DTO, no afirman que el Calendario actual ya posicione bien las continuaciones.
