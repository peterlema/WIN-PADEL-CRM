# ADM-02 — Validación

Registro de la primera etapa. Consultar [la segunda etapa](ADM-02-SEGUNDA-ETAPA.md) para los resultados de CI y el almacenamiento de revisiones.

Fecha: 05/12/2026. Candidata `0.26.9-adm02.0`. Base pública verificada: v0.26.8, `3fe6efc`; API v41.

## Ejecutado

- **15/15 pruebas del modelo, carga y revisión en memoria aprobadas**, con `node --test scripts/daily-control.test.mjs`. Cubren separación de cajas, centavos, medios mixtos, comprobantes, rendiciones por fecha, turnos nocturnos, fuentes caídas, paginación, idempotencia, concurrencia y retorno a pendiente sin revivir revisiones anteriores.
- **Prueba de contratos SQL aprobada**, con `PGlite` (PostgreSQL aislado) y el esquema existente: caja Recepción con cobro mixto, venta Shop compartiendo el turno y venta Bar independiente. Verifica importes por caja/unidad, permisos y comprobantes antes/después de marcar enviado. Compara caja, inventario y auditoría antes/después de consultar para comprobar que no hay escrituras. Reproduce una corrección aprobada de un turno cerrado y verifica que el desacuerdo entre arqueo heredado y ledger operativo quede señalado, con el importe como «Sin dato».
- **Compilación normal de la aplicación y compilación independiente de la vista de prueba aprobadas.** Se mantienen las advertencias preexistentes de empaquetado de PGlite (`node:module` y `eval`); no son errores de compilación.
- Lecturas productivas sólo de metadatos/definiciones y versión pública. No se usaron registros reales como fixtures ni se guardaron datos personales.

## Pruebas de navegador preparadas, pendientes de ejecución

Ocho recorridos definidos en `scripts/browser/daily-control.spec.js`, para Chrome y WebKit: resumen a 1280×800 sin desplazamiento horizontal, detalle financiero, revisada/invalidación, observada/nota obligatoria, descarte por Cancelar/X/Escape/afuera, rechazo/reintento/cierre bloqueado durante guardado, consulta parcial/sin repositorio y permisos/cambio rápido de fecha.

No se certifica que esos recorridos pasaron. El proceso local fue bloqueado al escuchar en `127.0.0.1:5224` (`EPERM`). La alternativa de abrir una vista autónoma como archivo fue rechazada por la política de URLs del navegador, que admite HTTP/HTTPS. No se tomaron capturas ni se verificó visualmente la candidata. La verificación en navegador de la versión pública sí se completó antes.

## Limitaciones para liberar

- Hace falta integrar el componente desde el frente de Administración.
- Hace falta aprobar e implementar persistencia y invalidación administrativa en servidor.
- Cobertura bancaria y comprobantes de Bar no están disponibles en los contratos usados.
- Comprobantes de Recepción/Shop están limitados por fecha civil; las consultas múltiples no son una instantánea atómica.
- Un desacuerdo de efectivo entre la consulta heredada de arqueos y el ledger operativo se señala como falta de dato; no se corrige silenciosamente desde React.
- No se integró, migró ni publicó esta candidata.
