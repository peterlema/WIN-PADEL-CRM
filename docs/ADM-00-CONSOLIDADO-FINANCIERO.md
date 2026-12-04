# ADM-00 — Corrección del consolidado financiero

Rama independiente: `fix/admin-financial-consolidation`, creada directamente desde `b4cf565` (`fix/bar-products-finance-release`). No se integró a main, no se publicaron versiones ni se ejecutaron escrituras en producción.

## Resultado y causa

Administración recibía los asientos compensatorios `CORRECTION` y `REVERSAL` del Bar, pero `win_admin_report_()` sólo suma `SALE`, `DEPOSIT` y `REFUND` como cobros, y `EXPENSE`/`WITHDRAWAL` como egresos. Por eso omitía los cambios de medio y las reversiones.

La vista conserva cada asiento con su identificador, importe firmado, medio, fecha, autor y origen. Para los cálculos clasifica las compensaciones de cobros como `SALE` y las reversiones de egresos con el tipo del asiento que compensan. `REFUND` conserva su tipo. No se modifica `win_admin_report_()`: sus agregaciones existentes quedan corregidas al consumir la vista normalizada. No se cambian las fórmulas del Bar.

| Caso comprobado | Administración y Bar |
| --- | --- |
| Venta $2.000 efectivo → transferencia → devolución $400 | Efectivo $0; transferencia $1.600; cobrado neto $1.600 |
| Correcciones efectivo → transferencia → tarjeta | Cada medio coincide, sin aumentar los cobros totales |
| Anulación completa después de correcciones | Cobro neto cero para esa venta |
| Cobro mixto $900 efectivo + $1.100 transferencia → devolución $400 transferencia | Efectivo $900; transferencia $700 para esa venta |
| Gasto o retiro $500,25, seguido de reversión | Efecto neto cero, tanto en efectivo como transferencia |
| Gasto a las 23:59:59 y reversión a las 00:00, hora argentina | Cada asiento corresponde a su fecha; neto conjunto cero |
| Cobro presente en el registro antiguo y nativo | Una sola contabilización |

Los originales, pagos, ajustes, auditorías, stock y ventas se comparan antes/después del parche. No hay actualizaciones, eliminaciones ni copias de movimientos financieros. Los asientos compensatorios permanecen visibles y el detalle original sigue en las tablas y auditorías existentes.

## Archivos y coordinación

| Archivo | Cambio |
| --- | --- |
| `supabase/operations/reports.sql` | Función pequeña compartida de clasificación `win_admin_bar_kind_()`; acceso sólo para `service_role` |
| `supabase/operations/manual-mode.sql` | Usa la misma clasificación en la rama nativa de Bar de `win_admin_ledger`. **Coordinar este archivo compartido** al integrar otros trabajos. Necesario para la inicialización real de la demo |
| `supabase/operations/admin-financial-consolidation.sql` | Parche idempotente para una base ya instalada; conserva las ramas, filtros antiduplicación y metadatos actuales de la vista |
| `scripts/admin-financial-consolidation.test.mjs` | Reproduce el fallo anterior, prueba la actualización y compara sus resultados con una demo nueva |
| `docs/ADM-00-CONSOLIDADO-FINANCIERO.md` | Informe y límites de verificación |

`src/demo/database.js`, `src/demo/schema.js`, `bar-products-finance.sql`, los componentes visuales y las migraciones existentes quedaron sin cambios. La demo ya carga `reports.sql` y `manual-mode.sql`, por lo que no necesita nuevas inclusiones ni sobreescrituras de esos archivos de otros trabajos.

Para una futura actualización de una base existente se entrega el SQL acotado `admin-financial-consolidation.sql`; no se debe volver a ejecutar todo `reports.sql` ni `manual-mode.sql`, porque contienen otras definiciones históricas. Ejecutar el parche en una transacción dentro del proceso de migración del release y validar conjuntamente con Bar `b4cf565`. El parche también tolera el esquema anterior a `reverses_id`; las compensaciones se reconocen cuando está aplicado el esquema del Bar.

## Pruebas realizadas

Todas las siguientes pruebas terminaron correctamente, con el SQL y la inicialización PGlite reales del repositorio, sin red ni movimientos en producción:

```sh
node scripts/admin-financial-consolidation.test.mjs
node supabase/tests/bar-products-finance.test.mjs
node scripts/payment-adjustments.test.mjs
node scripts/daily-reconciliation.test.mjs
node supabase/tests/shop.test.mjs
node scripts/demo-database.test.mjs
node scripts/admin-reports.test.mjs
node supabase/tests/operations.test.mjs
node node_modules/vite/bin/vite.js build
```

La prueba ADM-00 ejecuta dos preparaciones separadas: vista anterior seguida del parche, y demo nueva con la corrección. Compara exactamente totales, medios y categorías; verifica sumas diarias, idempotencia, identificadores únicos, conservación de registros y permisos. Las operaciones se ejecutan como `service_role` para comprobar los permisos reales del backend. El parche no altera la vista ni los saldos de Recepción.

Las regresiones cubren correcciones y devoluciones de Recepción, arqueo/exportación y fechas, reservas/clases/rendiciones, Shop y sus cobros mixtos, Bar y su catálogo/inventario/caja/devoluciones, y reinicio de demo sin persistencia. La compilación pasó con avisos de tamaño y de PGlite. La prueba de tablas de Administración pasó pese al aviso del entorno al intentar abrir el WebSocket de Vite.

## Verificación inicial y pendientes reales

- Se verificaron la rama local de Bar y el commit `b4cf565`. GitHub devolvió `package.json` de main con versión `0.25.2`. La rama del Bar declara `0.26.0`, todavía sin publicación por este trabajo.
- Supabase de producción se consultó sólo mediante SELECT: la vista nativa de Bar conserva el tipo original y `win_bar_cash_movements` todavía no tenía `reverses_id` al momento de la consulta. El historial mostró también las migraciones recientes de Recepción; no se modificaron.
- No se pudo confirmar directamente la versión servida por Cloudflare: los intentos de consulta fallaron por conectividad. `0.25.2` es la versión verificada en main, no una comprobación directa de la web publicada.
- Queda la ejecución en PostgreSQL independiente y la prueba visual conjunta del release. Se intentó iniciar PostgreSQL 17 local en un directorio exclusivo; el entorno bloqueó la creación de memoria compartida (`shmget: Operation not permitted`). No se afirma haber pasado esa prueba. El test admite `ADM_TEST_DATABASE_URL` con un servidor local aislado, crea bases de prueba únicas y las elimina al terminar.
- La integración, migración versionada y publicación corresponden al siguiente release autorizado. Este trabajo entrega el parche revisable y probado en PGlite; no habilita por sí solo la publicación de otros cambios.
