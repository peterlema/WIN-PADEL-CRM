# ACA-02 — Clase anterior con repetición seleccionada

Caso reportado el 05/12/2026 sobre v0.26.5, commit publicado `2585965`: al cargar una clase del 04/12 con «Repetir esta clase semanalmente», aparece un error que exige fecha inicial futura y fecha final dentro de un año.

## Causa confirmada

La función real `win_fixed_classes_api` admite vencimiento nulo, pero rechaza iniciar una serie antes de hoy. El checkbox permitía volver a marcar repetición para una fecha pasada. El mensaje de la API conserva el texto de una implementación anterior que exigía fecha final.

## Corrección preparada

- El checkbox queda desmarcado y deshabilitado para fechas pasadas, con una explicación de que se cargará sólo esa clase.
- El guardado vuelve a verificar la fecha para impedir que un borrador con repetición desactualizada se envíe como serie. La carga histórica utiliza `calendar.create` existente.
- Calendario traduce `CLASS_SERIES_INVALID` a un mensaje vigente; no depende de redesplegar la API para eliminar la exigencia falsa de fecha final.
- La repetición desde hoy o una fecha futura conserva `classUntil: null` y el circuito existente de series indefinidas.

No se cambian reglas de servidor, funciones SQL, permisos, disponibilidad, confirmación de dictado, cobros ni datos reales. Crear una clase anterior no la confirma automáticamente como dictada.

## Validación

- Compilación de producción aprobada. Avisos existentes de tamaño de chunks y PGlite.
- `scripts/calendar-attendance-save.test.mjs` aprobada en base aislada: crear y confirmar una clase anterior como Recepción, desmarcar y reconfirmar, preservar rendición, dinero, auditoría e idempotencia.
- Se agregaron dos casos de navegador para Chrome y WebKit: carga individual histórica, y error/reintento de una serie indefinida conservando el borrador.
- Ejecución local de navegador bloqueada antes de las aserciones: el entorno no permite abrir el servidor local; con los assets interceptados tampoco se pudo lanzar Chrome y falta el ejecutable de WebKit. Se incluye un workflow específico para ejecutarlos en GitHub. No se declaran aprobados hasta contar con ese resultado.

## Coordinación

Único componente operativo compartido: `src/pages/Calendario.jsx`, en el error, envío y checkbox de recurrencia. Mantiene el guardado y cierre existente. Versión de preparación `0.26.6-academy.1`, pendiente de la numeración final de Dirección técnica. No integrar ni publicar en paralelo con otro trabajo sobre Calendario. Las herramientas de chats no respondieron durante esta revisión, por lo que no se afirma haber enviado un aviso a Dirección técnica.
