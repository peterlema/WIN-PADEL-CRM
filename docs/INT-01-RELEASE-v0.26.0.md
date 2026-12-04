# INT-01 — Integración WIN Gestión v0.26.0

Rama: `release/v0.26.0`. Integración de código: `4cf8533535636897213d92cfdcc000171ba342b8`.
Base exacta: main `6a09a1c281f3912cd28dabb0fb4067e8ba0e3eb2` (Recepción v0.25.3).
Validación ampliada: `d227a630831415f646c2bc86ce4fff140d1becd1`.
Segundo padre: Administración `a965812d903bce4431fe30e0c893960f16670bc4`, que ya contiene Bar `b4cf565e97a24eafe160d9bcf6a23bf34777d646`. No se integró el PR #34.

## Alcance y conflictos

Se reutilizaron los componentes y SQL terminados de Bar y Administración. Sin funciones nuevas de negocio ni cambios visuales adicionales a los ya entregados por Bar.

| Archivo compartido | Resolución |
| --- | --- |
| `src/demo/database.js` | Conserva las dos migraciones de Recepción en la lista de carga y agrega el SQL de Bar |
| `src/demo/schema.js` | Ejecuta ambos parches de Recepción y después Bar; no reemplaza ninguno |
| `package.json`, `package-lock.json` | Versión 0.26.0 y pruebas de Bar; mismas dependencias de aplicación |
| `supabase/operations/manual-mode.sql` | Integración automática revisada; conserva ramas de Recepción/Shop y normaliza compensaciones del Bar |
| `supabase/operations/reports.sql` | Conserva reportes existentes y agrega la clasificación financiera de ADM-00 |

Se agregaron únicamente herramientas de validación del release: `scripts/release-upgrade.test.mjs`, `playwright.release.config.js`, `playwright.release-bar-legacy.config.js` y `.github/workflows/release-integration.yml`. El workflow sólo ejecuta pruebas y compilación; no despliega.

## Verificaciones iniciales

- Referencias remotas de main, Bar y Administración coinciden con los commits informados.
- La web publicada se observó en navegador como **v0.25.3 · 6a09a1c**. `win-api` está ACTIVE, versión 36, con `verify_jwt=false`; no se desplegó ninguna función.
- SELECT de producción confirmó las migraciones `20261204032047_win_reception_payment_history` y `20261204032052_win_reception_transfer_reconciliation` registradas.
- La inspección de catálogo confirmó también que existen el índice y la restricción de productos requeridos por la migración y las 16 columnas esperadas de `win_admin_ledger`.
- SELECT confirmó que falta `win_bar_cash_movements.reverses_id` y no existe `win_admin_bar_kind_(text,uuid,text)`: Bar/ADM-00 todavía no están aplicados.
- Producción sólo se consultó. No se crearon movimientos, usuarios, ventas ni reservas en producción.

## Migraciones previstas

Aplicar exclusivamente estos dos archivos, en este orden:

1. `supabase/migrations/20261203020713_win_bar_products_finance.sql`.
2. `supabase/migrations/20261204034215_win_admin_financial_consolidation.sql`.

El primero es el SQL versionado de Bar ya entregado. El segundo se generó para este release y coincide byte a byte con `operations/admin-financial-consolidation.sql`. Los dos parches ya aplicados de Recepción permanecen intactos. No volver a ejecutar los archivos completos `reports.sql` ni `manual-mode.sql` en producción.

La fecha del archivo de Bar es anterior a las dos migraciones de Recepción instaladas; no usar un `db push --include-all` indiscriminado, porque el repositorio también tiene archivos históricos con nombres distintos del registro remoto. La publicación debe ejecutar selectivamente estos archivos y registrar sus versiones reales según el mecanismo utilizado. Bar no es reejecutable: verificar esquema e historial antes de aplicarlo; el parche ADM-00 sí admite reejecución. Cada archivo debe ejecutarse en transacción, abortando ante el primer error.

## Pruebas

- **51 suites existentes aprobadas, más la suite nueva de actualización (52 en total)**: scripts JavaScript, SQL real en PGlite y dos suites Python. Incluyen Recepción, calendario, abonos, clases/alumnos, rendiciones, correcciones/devoluciones, conciliación, Bar, Shop, reportes y recuperación.
- **Actualización desde main exacto aprobada en PGlite**: prepara una base con el código SQL de `6a09a1c`, genera operaciones ficticias sólo en esa base descartable y aplica los dos archivos versionados. Compara todas las filas y columnas previas de **68 tablas**. Conserva pagos, movimientos, inventario, ventas y auditorías; los campos nuevos son aditivos.
- En esa actualización, la venta Bar de $2.000 efectivo corregida a transferencia con devolución de $400 termina en efectivo $0 / transferencia $1.600 en Bar y consolidado. Los totales de Recepción y Shop siguen iguales.
- ADM-00 prueba también gastos/retiros revertidos con neto cero, cobros mixtos, cambio de día argentino, antiduplicación e idempotencia.
- Compilación Vite y `deno check supabase/functions/win-api/index.ts` aprobados. Avisos existentes de tamaño de bundles y PGlite; sin error de compilación.
- **PostgreSQL 17 independiente en CI: aprobado** en tres trabajos separados: actualización desde main (68 tablas), Bar (incluida concurrencia de última unidad/correcciones/categorías) y Administración (actualización y demo equivalentes).
- **Regresión completa, tipos y compilación en CI: aprobados** en la primera ejecución.
- El entorno local restringió PostgreSQL (`shmget`) y servidor de navegador (`listen EPERM`); esas comprobaciones se completaron correctamente en CI aislado.
- **105 ejecuciones de navegador aprobadas** en Chrome/Chromium y WebKit sobre macOS: 38 de la integración principal, 54 de Bar/caja/cuentas/transferencias/importes, 6 de productos/finanzas en escritorio y móvil, 3 de rendiciones y 4 de calendario/participantes. Incluyen todas las especificaciones de navegador existentes; algunas se repiten por motor y configuración.
- **CI ampliado: los nueve trabajos finalizaron correctamente** (regresión/compilación, tres PostgreSQL y cinco grupos de navegador). No quedan fallos técnicos reproducidos en las suites ejecutadas.

CI inicial: https://github.com/peterlema/WIN-PADEL-CRM/actions/runs/47261852562

CI ampliado a todas las suites de navegador: https://github.com/peterlema/WIN-PADEL-CRM/actions/runs/47262273006

## Publicación — sólo después de autorización del coordinador

1. Confirmar que main, versión web, esquema e historial no cambiaron desde esta revisión. Evitar otras publicaciones simultáneas.
2. Obtener respaldo recuperable de la base y definiciones afectadas, historial de migraciones y configuración/versiones de win-api y Worker; mantenerlo fuera de Git y de los artefactos públicos. Verificar restauración en un entorno aislado.
3. Pausar brevemente escrituras de Bar y coordinar el corte operativo; no reemplazar ni reimportar movimientos históricos.
4. Aplicar sólo las dos migraciones anteriores, verificando columnas/funciones/vista y saldos antes y después. No repetir migraciones de Recepción ni seeds de demo.
5. Tras autorización, integrar esta rama a main. Desplegar `win-api` desde ese mismo commit y su conjunto completo de archivos, conservando secretos y configuración JWT existentes. Publicar el frontend en el Worker existente, con base `/`, y comprobar versión y commit visibles. No activar manualmente un workflow de Pages como sustituto de Cloudflare.
6. Verificar acceso, consultas de Recepción, Bar, Shop y Administración sobre operaciones reales existentes, sin crear pruebas en producción. Comprobar por medio de pago, saldos y existencias, y luego reabrir operaciones.

## Recuperación ante fallos

- Si falla una migración antes del COMMIT, hacer ROLLBACK y mantener el frontend/backend anterior. No marcar como aplicada una migración que no terminó.
- Si Bar quedó aplicado y ADM-00 falló, mantener escrituras de Bar pausadas y corregir/reintentar sólo ADM-00. No intentar repetir Bar ni eliminar categorías/columnas para simular un retroceso.
- Si falla el despliegue web o de win-api, restaurar la versión de aplicación anterior conservada, con la base aditiva y el consolidado corregido. Validar compatibilidad antes de reabrir; priorizar una corrección hacia adelante si ya hay operaciones nuevas.
- Nunca borrar compensaciones, movimientos, auditorías o existencias para recuperar el servicio. No ejecutar un down destructivo ni restaurar un respaldo sobre cobros posteriores al corte. Una restauración de datos requiere un plan de reconciliación de esas operaciones y autorización específica.

## Criterio de cajas y bloqueo de alcance

**Shop ya comparte el turno y la caja de Recepción en main.** `supabase/operations/shop.sql` registra cada venta mediante `win_cash_entry` en `win_cash_shifts`, con unidad SHOP. `docs/SHOP.md` describe explícitamente ese funcionamiento. La prueba existente comprueba que una venta Shop incrementa el efectivo esperado de Recepción y no toca Bar. El release conserva este circuito y sus saldos; no introduce esa relación.

Bar tiene caja independiente. Shop mantiene catálogo, inventario y detalle financiero propios, pero no una apertura/cierre de caja separados de Recepción. Por lo tanto, el criterio de **tres cajas independientes** no está cumplido, aunque la integración no presenta esa regresión. Separar Shop ahora sería un cambio funcional fuera de los límites de INT-01. El coordinador debe resolver esa diferencia de alcance antes de declarar cumplidos todos los criterios o autorizar publicación.

## Estado final

La integración de Bar/Administración sobre Recepción está validada en PGlite, PostgreSQL 17 y navegador, con compilación y tipos aprobados. **No está listo para publicar bajo todos los criterios solicitados mientras quede sin resolver la independencia de Caja Shop respecto de Recepción.** No se integró a main, no se migró producción ni se publicó. La autorización de publicación sigue pendiente y es adicional a esa definición de alcance.

## Archivos modificados frente a main

- `.github/workflows/bar-products-finance.yml`
- `.github/workflows/release-integration.yml`
- `docs/ADM-00-CONSOLIDADO-FINANCIERO.md`
- `docs/BAR-PRODUCTOS-FINANZAS.md`
- `package-lock.json`
- `package.json`
- `playwright.bar-products-finance.config.js`
- `playwright.release-bar-legacy.config.js`
- `playwright.release.config.js`
- `scripts/admin-financial-consolidation.test.mjs`
- `scripts/bar-transactions.test.mjs`
- `scripts/browser/bar-products-finance.spec.js`
- `scripts/browser/money.spec.js`
- `scripts/release-upgrade.test.mjs`
- `src/bar-daily.css`
- `src/barDisplay.js`
- `src/barTransactions.js`
- `src/components/AdminReportUI.jsx`
- `src/components/BarFinance.jsx`
- `src/components/BarInventory.jsx`
- `src/components/BarProductManager.jsx`
- `src/components/QuickBar.jsx`
- `src/components/StockCatalog.jsx`
- `src/demo/database.js`
- `src/demo/schema.js`
- `src/pages/Bar.jsx`
- `supabase/functions/win-api/barErrors.ts`
- `supabase/functions/win-api/barManagementErrors.ts`
- `supabase/functions/win-api/index.ts`
- `supabase/migrations/20261203020713_win_bar_products_finance.sql`
- `supabase/migrations/20261204034215_win_admin_financial_consolidation.sql`
- `supabase/operations/admin-financial-consolidation.sql`
- `supabase/operations/bar-products-finance.sql`
- `supabase/operations/manual-mode.sql`
- `supabase/operations/reports.sql`
- `supabase/tests/bar-products-finance.test.mjs`
- `docs/INT-01-RELEASE-v0.26.0.md`
