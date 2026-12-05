# Mensaje para W Diseño — EVT-02

Necesitamos coordinar la visualización de Eventos nocturnos sobre v0.26.8 (main 3fe6efc). El backend de feat/events-overnight está preparado en PR #53. No se modificaron Calendario.jsx ni CalendarGrid.jsx respecto de esa base.

Caso: Cancha Abierta 21:30–00:30/01:00, varias canchas y serie semanal indefinida. El backend proyecta la ocupación en ambos días, conservando una única edición. Ambos tramos traen el mismo seriesId/sourceDate; ésos son los identificadores para abrir EventsDesk.

Campos de calendar.range para eventos:

- date: fecha civil del tramo; businessDate/originDate: jornada comercial donde comenzó.
- gridStartMinute/gridEndMinute: minutos civiles (1290–1440 el primer tramo; 0–60 la continuación hasta 01:00).
- startsAt/endsAt: instantes del tramo. eventStartsAt/eventEndsAt: instantes completos.
- duration: duración del tramo. eventDuration: duración total (210 minutos).
- continuation: true para el tramo del día siguiente. readOnly se conserva.

Cambio mínimo propuesto en src/components/CalendarGrid.jsx: mostrar las continuaciones en una banda de «Madrugada de esta fecha», por cancha y también en Semana, fuera del cuerpo comercial habitual. La grilla comercial ya muestra 07:00–01:00: conservar en ella el evento completo usando eventDuration/eventEndsAt para dibujo y bloqueo de celdas en la jornada de origen. No usar duration=150 para liberar equivocadamente 00:00–01:00. Mantener los tramos de continuación fuera del cuerpo comercial, donde minutes('00:00') los colocaría como 1440.

Rotular «Continúa desde [fecha] · hasta 01:00» y el rango completo «21:30–01:00 (+1 día)». Un clic en cualquiera abre la misma edición. No crear registros ni duplicar participantes/cobros. Si el contador representa ediciones, deduplicar por seriesId/sourceDate. No habilitar arrastre genérico de proyecciones.

No basta cambiar la hora inicial a 00:00 con cierre 25:00: duplicaría horas y afectaría la selección comercial. Convertir toda la agenda a días civiles exigiría adaptar reservas/clases y las acciones antes de 06:00; no hacerlo parcialmente en EVT-02.

Contrato detallado: docs/EVT-02-CALENDARIO-CONTRATO.md. Pruebas requeridas al integrar: Día/Semana, 21:30–00:30 y 21:30–01:00, dos canchas, cambio de semana/año, ambos accesos a la misma edición, franja realmente ocupada sin celdas libres falsas, cancelación/reprogramación y un solo movimiento económico.

La migración 20261205215733_win_events_overnight.sql queda pendiente. No aplicar ni publicar hasta que Dirección Técnica valide el conjunto visual y backend.
