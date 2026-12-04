# Guardado y cierre — estándar permanente

## Regla

Un editor de un registro guarda y vuelve a la vista anterior en una sola acción.
Para ediciones comunes el botón se llama **Guardar y cerrar**. Las acciones con
significado operativo mantienen su nombre explícito (Crear reserva, Confirmar
cobro, Registrar salida, Crear rol, Guardar corrección) y cierran su editor puntual
al confirmar el éxito. No se agrega una segunda confirmación.

| Situación | Comportamiento obligatorio |
| --- | --- |
| Guardado confirmado | Cerrar el editor y actualizar la pantalla anterior con la respuesta o la consulta existente, sin recargar la página. |
| Detalle sin cambios | Cerrar sin escribir. En el detalle de actividad, Guardar y cerrar también sale si no hay una modificación pendiente. |
| Cancelar / X / Escape / afuera | Descartar únicamente el borrador local; conservar operaciones ya confirmadas. |
| Validación o rechazo del servidor | Mantener abierto el editor, conservar campos y mostrar el error. Permitir corregir y reintentar. |
| Solicitud en curso | Bloquear el doble envío y el cierre, incluidos X, Escape y clic afuera. |
| Resultado financiero incierto | Conservar solicitud, identificador y controles de recuperación existentes hasta conocer el resultado. |
| Operación confirmada pero falla la actualización visual | No reenviar el guardado; mostrar que ya se confirmó y permitir actualizar la vista. |

La confirmación de un cobro es independiente de cualquier borrador de actividad.
Cancelar una edición posterior no deshace ese cobro. Las comprobaciones de permisos,
versiones, disponibilidad, importes e idempotencia siguen en el servidor.

## Componentes

- `components/Modal.jsx`: recibe `busy` y, cuando corresponde, `closeDisabled`.
  Centraliza el bloqueo de X, Escape y clic afuera; los botones Cancelar y Guardar
  deben usar el mismo estado de bloqueo del dueño del formulario.
- Los hooks `useBarTransaction` y `useShopRequest` conservan bloqueo inmediato,
  recuperación e identificadores. No reemplazarlos por otro mecanismo de cobros.
- `useActionLock` protege acciones simples contra dos envíos en el mismo render.
  Adquirir antes de escribir y liberar en `finally`; cerrar únicamente en la rama
  de éxito. No confundir éxito de escritura con éxito de recarga de la lista.
- `ValidatedForm` y las validaciones existentes se reutilizan. El componente Modal
  no deduce éxito a partir de un cambio de `busy` ni envía formularios por sí solo.
- Las listas de selección y formularios usan copias locales del registro. No
  modificar objetos compartidos al editar ni guardar implícitamente al cerrar.

## Revisión de superficies existentes

| Superficie | Criterio aplicado / conservado |
| --- | --- |
| Reservas, abonos, clases y alumnos (`Calendario`) | Creación/edición cierran y actualizan calendario. Guardar estado cierra; sin cambios sólo cierra. Cobro puntual vuelve al calendario. Error de traslado conserva destino y ventana. |
| Ficha y espera de abonos (`AbonosDesk`) | Notas, seguimiento, ausencia e interesado cierran la ficha al confirmarse y actualizan la agenda. Cancelar ficha conserva las notas ya guardadas. |
| Clientes y espera general (`CalendarClients`) | Guardado cierra el editor; error de cliente se muestra dentro del formulario. Cancelar descarta campos locales. |
| Horarios de recepción (`CalendarTools`) | Agregar horario cierra; quitar un horario desde la lista sigue permitiendo administrar la lista. El cobro de Bar vinculado informa al dueño de la ventana cuando está ocupado. |
| Recepción y rendiciones (`OperationalReception`) | Los editores existentes cierran al confirmar; cierre de turno pliega su formulario y actualiza Caja. Se conserva recuperación ante resultado incierto. |
| Correcciones y solicitudes (`PaymentAdjustments`, `ReceptionTools`) | Cierre sólo al confirmar; rechazo conserva datos; recuperación conserva la misma solicitud. Una corrección anidada vuelve al detalle anterior actualizado. |
| Bar: productos/categorías, compras, inventario, caja y cuenta bancaria | Los editores ya cerraban al confirmar; ahora exponen el bloqueo al Modal compartido. Catálogo usa Guardar y cerrar. |
| Bar: cuentas privadas | Crear cuenta y cobrar cierran sus ventanas. Guardar condiciones vuelve a Movimientos; Cancelar también vuelve sin modificar condiciones. |
| Bar: finanzas y borradores de beneficios | Confirmación puntual cierra el editor; X no interrumpe una escritura. Se conservan las referencias y compensaciones existentes. |
| Shop: productos, categorías, stock y confirmación de venta | Los editores existentes cierran y actualizan sus listas; bloqueo central durante la transacción. |
| Configuración y usuarios/roles | Los formularios existentes se ocultan al confirmar y conservan campos ante error. Bloqueo inmediato de solicitudes y Cancelar deshabilitado durante guardado. |
| Administración, tablas e historia docente | Ventanas de consulta: cerrar no escribe. Filtros, orden y selección de columnas son controles de consulta, no editores de registros. |
| Catálogo/costos heredados (`StockCatalog`, `BarCosts`) | Edición de producto heredada ya termina al guardar; el catálogo editable actual usa BarProductManager. La historia de costos es una consulta. No se reactiva código heredado ni se reconstruye el catálogo. |

## Procesos continuos

Venta rápida de Bar y Shop permanece disponible después de una venta: se cierra
la confirmación puntual y se prepara el próximo carrito. También permanecen
disponibles los filtros de reportes, el marcado de comprobantes y las consultas de
historial. Son acciones inmediatas o mesas de trabajo, no editores de un registro.
La salida excepcional por cambio de permisos que exige volver a iniciar sesión
mantiene el comportamiento de autenticación existente.

## Aceptación y coordinación

Probar al menos éxito con actualización, X/Cancelar/Escape sin guardar, cierre sin
cambios, rechazo con campos conservados, reintento y envío doble con respuesta
demorada. Hacerlo en demo aislada, nunca con movimientos ficticios productivos.

Este cambio parte de main `479ee74` (v0.26.3), modifica sólo frontend, pruebas y
normas. No requiere migraciones ni despliegue de Edge Functions. La integración
debe revisar con Dirección Técnica los cambios compartidos en Calendario, Modal,
editores de Bar/Shop y sus selectores de prueba. La versión candidata no debe
confundirse con la versión publicada hasta verificar su commit en la web.
