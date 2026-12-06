# ADM-02 — Control Diario y Conciliación de Cajas

Este documento registra la primera entrega. La persistencia y las condiciones actuales están en [ADM-02 — Segunda etapa](ADM-02-SEGUNDA-ETAPA.md).

Fecha: 05/12/2026. Rama: `feat/adm-02-daily-control`.
Base: `main` local/remoto conocido `3fe6efc`, v0.26.8. Candidata local: `0.26.9-adm02.0`.

## Estado y alcance

Componente independiente en `src/features/daily-control/DailyControl.jsx`, sin incorporación a navegación ni Administración. Consulta por fecha con resumen compacto, tres puestos, alertas y detalles plegados. Shop conserva su caja física compartida con Recepción; aparece separado en cobros por unidad. Bar conserva su caja propia.

La consulta usa contratos existentes y no escribe movimientos, inventario, controles operativos ni auditorías. El registro de revisión está deshabilitado si no se inyecta un repositorio. La vista aislada usa datos ficticios y un repositorio en memoria con aviso explícito: no constituye persistencia productiva.

No se modificaron `OperationalAdmin.jsx`, Caja, Recepción, Bar, Shop, Calendario, API ni archivos SQL. Los únicos archivos compartidos modificados son `package.json` y `package-lock.json`: versión candidata y comandos de pruebas. No se agregaron dependencias.

No se integró a `main`, no se aplicaron migraciones y no se publicó.

## Verificación inicial

- Web pública: pantalla de acceso con `WIN Gestión v0.26.8 · 3fe6efc`, observada en navegador el 05/12/2026.
- GitHub `main`: `package.json` v0.26.8, consultado por conector.
- Supabase `cqvoherekzntmhyzdidj`: `win-api` ACTIVE, versión 41.
- Lectura de catálogo y definiciones: existen `win_admin_cash_control`, `win_admin_report_`, `win_daily_export`, `win_bar_finance_api` y la estructura de turnos Bar. `win_admin_cash_control` consulta movimientos físicos; el reporte operativo usa `win_ops_ledger`. Si sus efectivos esperados difieren, el componente muestra conflicto y deja esperado/diferencia como «Sin dato».
- Ya existe conciliación operativa de transferencias y exportación diaria. No se vuelven a implementar. La revisión administrativa propuesta tiene otra finalidad.

## Contratos reutilizados

| Acción existente | Uso | Límites y significado |
| --- | --- | --- |
| `ops.admin {start,end}` | Totales netos, categorías/unidades, medios, pendientes por profesor, controles, correcciones, movimientos y auditoría | Detalle financiero hasta 5.000 filas; auditoría hasta 200. Los totales pueden incluir historia importada; se avisa si se detecta en el detalle. |
| `admin.control {start,end}` | Apertura/cierre, responsable, inicial/esperado/contado/diferencia y transferencias de Recepción | Hasta 200 turnos. No tiene reconciliación bancaria. Arqueos comparados contra el reporte operativo para detectar diferencias entre fuentes. |
| `bar.inventory.finance.snapshot {start,end}` | Todos los turnos Bar que intersectan la fecha, responsables y totales del servidor | Incluye turnos iniciados antes de la fecha y abiertos al consultarla. Los importes son del turno completo, no un total diario. Evita usar `cash.state`, que limita a 50 turnos. |
| `ops.history {start,end,offset,includeActivity:false}` | Estado de envío al grupo de comprobantes de Recepción/Shop | Paginación de 100 filas hasta 20.000; deduplicación por movimiento. Filtra registros activos y turnos de la jornada. La fecha del endpoint es la de registro civil, por eso no certifica turnos que cruzan medianoche. |

Los totales monetarios provienen del servidor. La única suma local agrupa categorías ya calculadas por unidad para su presentación, en centavos; no genera asientos ni recalcula reglas de caja. Fondos iniciales, esperados y contados se muestran por turno: nunca se suman entre turnos consecutivos. El detalle conserva devoluciones y compensaciones firmadas del reporte.

El estado de revisión («Pendiente», «Revisada», «Observada») permanece separado del estado de caja y de la conciliación. Revisada indica supervisión de la evidencia disponible; no certifica acreditaciones bancarias ni cobertura completa.

## Interfaz e integración propuesta

Dirección puede incorporar posteriormente el componente dentro de Control, preservando la navegación existente:

```jsx
import DailyControl from '../features/daily-control/DailyControl.jsx'

<DailyControl user={user} />
```

Con esa integración funciona la consulta de sólo lectura. Los endpoints actuales verifican permisos en servidor; el control de rol de React es sólo presentación. En esta entrega no se modifica el archivo anfitrión.

Props adicionales: `initialDate` ISO, `api(action,payload)` para usar el adaptador existente o pruebas y `reviewRepository` para la persistencia futura. El repositorio implementa `get(date)` y `save({date,status,note,key,expectedVersion,requestId})`, y devuelve `{latest,audit,version}`. `latest` incluye `status`, `note`, `responsible`, `at` y `evidenceKey`.

**El contrato de repositorio es nuevo y propuesto; no existe una acción productiva que lo implemente.** `reviewMemory.js` sólo demuestra el flujo, idempotencia, control de versión, auditoría y retorno a pendiente al observar cambios. No importarlo en la aplicación productiva. La marca de invalidación en memoria es permanente hasta una nueva revisión, aun si se restauran los importes anteriores. Fuera de memoria, la transición debe ejecutarse en servidor.

La comparación de evidencia local es conservadora y sólo cubre datos consultados. No detecta de forma garantizada cambios fuera de los límites, cambios no observados entre dos consultas ni cambios en días anteriores cuya auditoría queda fuera del período. No sustituye una revisión monotónica del servidor.

## Propuesta técnica para Dirección — pendiente de coordinación

No se incluye SQL ejecutable ni se alteran funciones actuales.

1. **Lectura consistente.** Agregar una acción de supervisión que devuelva las mismas fuentes en una sola transacción/instantánea, con `sourceRevision` monotónica y cobertura por fuente. Consultar comprobantes por turno/jornada, sin depender exclusivamente de la fecha civil del historial. Traer las correcciones por movimiento original y resolver el desacuerdo entre `admin.control` y el ledger operativo desde un único cálculo del servidor.
2. **Persistencia de revisión.** Tabla propuesta `win_admin_day_reviews`: club/organización, jornada, estado `PENDING|REVIEWED|OBSERVED`, observación, versión de la fila, `reviewed_source_revision`, responsable y fecha del servidor. Clave única club/jornada. No recibir responsable ni fecha del navegador como autoridad.
3. **Auditoría append-only.** Tabla propuesta `win_admin_day_review_events`: revisión/jornada, estado anterior y nuevo, responsable, fecha, observación, revisión de origen y solicitud idempotente. Conservar todas las observaciones e invalidaciones.
4. **Invalidación duradera.** Toda mutación relevante incrementa la revisión de cada jornada afectada y pasa a `PENDING` una revisión previa, agregando un evento. Cubrir altas, correcciones, devoluciones, reversos, cierres, marcas de comprobantes, clases y aplicaciones de rendición. Si cambia la fecha/turno, invalidar las jornadas anterior y nueva. Una rendición de hoy aplicada a una clase anterior afecta ambas consultas. Restaurar importes anteriores no restaura el estado Revisada.
5. **Concurrencia.** Guardado de revisión con bloqueo/transacción, `expectedVersion`, `sourceRevision` y `requestId`. Verificar de nuevo la revisión de origen dentro de la misma transacción: rechazar si la jornada cambió; repetir la misma solicitud devuelve la confirmación anterior. La recarga previa del componente no cubre esa carrera por sí sola.
6. **Permisos.** Mantener el esquema de sesiones de `win-api`, validar ADMIN y pertenencia al club en servidor; RLS, sin acceso público directo a revisiones/eventos. No usar localStorage como auditoría. Sin escrituras directas del navegador a tablas.
7. **Nocturnidad y bancos.** Confirmar la definición de jornada operativa de Bar antes de atribuir el turno completo a un único día. Separar transferencias registradas, comprobantes enviados y acreditaciones bancarias. Sin importación/consulta bancaria no mostrar «Banco conciliado».

Pruebas de aceptación de esa futura integración: cambio posterior a revisión, corrección de una jornada vieja, restitución de importes, aplicación de rendición a otro día, doble guardado, concurrencia de administradores, respuesta perdida, fallo de una fuente y turnos cruzando medianoche.

## Pruebas y ejecución

```sh
npm run test:daily-control
npm run test:daily-control-contracts
npm run build
npx vite build --config vite.daily-control.config.js
npm run test:daily-control-ui
```

El runner UI usa el Playwright ya empleado por las demás configuraciones del repositorio, con Chrome y WebKit; no se agrega dependencia. Requiere un entorno con esos navegadores disponibles. La vista de prueba se abre con `npm run dev` en `/adm02-preview.html`. Usa exclusivamente fixtures, bloquea llamadas externas en las pruebas y no toma sesiones reales. La vista de prueba no se incluye en el build normal de la aplicación.

Resultados ejecutados y pendientes se registran en `docs/ADM-02-VALIDACION.md`.
