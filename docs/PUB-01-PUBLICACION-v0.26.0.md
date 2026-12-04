# PUB-01 — WIN Gestión v0.26.0 publicada

Fecha: 04/12/2026, horario argentino. Dirección y coordinación técnica autorizaron el release y el inicio del corte operativo. Se acepta temporalmente la caja compartida de Shop y Recepción; su separación queda fuera de v0.26.0.

## Resultado

- Publicación verificada en la web: **WIN Gestión v0.26.0 · 8ed46e1**.
- Commit de main/publicación: `8ed46e125faf9b65a4868e542337e2165c2a90ee`.
- Release validado: `f2fe8f1d20e008156b22d352403017df01eefebf`; integración previa `4cf8533` y CI completo `d227a63`.
- Main anterior: `6a09a1c281f3912cd28dabb0fb4067e8ba0e3eb2`.
- El commit de publicación une main y el release sin cambiar el árbol validado: `d468ba7fb83209f9f2f72b60f373eb3cd38f4f91`.
- `win-api` **v37 ACTIVE**, `verify_jwt=false`, seis archivos comparados contra el release sin diferencias. Se conservaron las variables y secretos existentes.
- Cloudflare: Worker `win-padel-crm`, despliegue **d58e5025**, estado Ready y **100% del tráfico**. Publicado 04/12/2026 01:31:49, hora argentina.
- PR #34 cerrado/documentado por incorporación a través del release. No se volvió a ejecutar una integración de ese borrador. GitHub lo reconoce incorporado por la relación de ancestros.

## Migraciones aplicadas exclusivamente

| Archivo autorizado | Registro creado por Supabase | Resultado |
| --- | --- | --- |
| `20261203020713_win_bar_products_finance.sql` | `20261204042850_win_bar_products_finance` | Aplicado |
| `20261204034215_win_admin_financial_consolidation.sql` | `20261204042900_win_admin_financial_consolidation` | Aplicado |

Supabase asignó las versiones del momento de aplicación. Se usó exactamente el contenido de los dos archivos autorizados. No se ejecutó `db push --include-all`, no se repitieron las migraciones de Recepción y no se volvieron a ejecutar `reports.sql` ni `manual-mode.sql` completos.

La primera solicitud de Bar expiró sin ejecutarse. Se verificó que la tabla y el registro seguían ausentes antes de reintentar. El segundo intento y ADM-00 terminaron correctamente.

## Respaldo y preservación

Se generó un respaldo lógico privado de las 82 tablas existentes de aplicación, autenticación propia e historial de migraciones, con 727 registros y sus definiciones. Incluye 156 funciones, cuatro vistas, 461 restricciones, 69 índices adicionales, 28 triggers, secuencias y permisos. No es un respaldo de los objetos de Storage ni de todos los servicios administrados de Supabase.

La restauración desde los JSON se verificó en una base aislada. También se verificó por separado la restauración directa del SQL autocontenido. Sobre la copia restaurada se ensayaron las dos migraciones conservando todas las filas y columnas anteriores de las 82 tablas. El paquete incluye los fuentes de v0.25.3 y v0.26.0, y el código real de win-api v36 para recuperación. Se conservó privadamente fuera de Git; no se consiguió crear el adjunto persistente.

Antes y después de las migraciones se compararon conteos y huellas del contenido completo de las columnas anteriores de las 82 tablas. **Sin diferencias.** En el historial se excluyeron de esa comparación únicamente los dos registros nuevos esperados. Se repitió la comprobación tras el despliegue, antes de reabrir la operación: sin diferencias.

Esto incluye movimientos financieros, pagos, saldos, existencias, ventas, auditorías y cuentas. No se crearon reservas, cobros, ventas, productos de ejemplo ni movimientos ficticios en producción. Las categorías nuevas derivan exclusivamente del catálogo existente.

## Verificaciones posteriores

- Columnas, tablas, clasificación del consolidado e historial instalados; las dos tablas nuevas tienen RLS activo.
- Bar y la rama nativa de Administración coinciden exactamente en los registros reales por medio de pago.
- `win_admin_report_` y `win_bar_period_summary` responden correctamente sobre los datos reales, en una transacción de sólo lectura y como service_role.
- Frontend visible con versión y commit correctos; Cloudflare Ready con tráfico completo.
- El smoke público de CI verificó HTTP 200 del frontend v0.26.0, versión de API v0.26.0, CORS de la aplicación y rechazo 401 sin sesión; sin ventas ni escrituras. [Registro](https://github.com/peterlema/WIN-PADEL-CRM/actions/runs/47266984631/job/144819940983).
- Demo de la web publicada: Recepción, Bar, Finanzas del Bar, Shop y Administración cargaron correctamente. La demo se cerró al terminar; no se realizaron escrituras reales.
- No se hizo una nueva operación financiera real ni una sesión autenticada del frontend con credenciales del personal. La comprobación real fue de lectura SQL y de los archivos desplegados; las operaciones completas se validaron en los entornos aislados del release.

El corte operativo se dio por terminado tras estas comprobaciones y se informó que podían retomarse las cargas y cobros.

## Pruebas y pendientes de CI

El release conserva el CI validado: nueve trabajos aprobados, 52 suites y 105 ejecuciones de navegador, además de PostgreSQL 17, compilación y tipos.

La integración a main volvió a disparar workflows históricos. Al momento de esta entrega, 17 finalizaron correctamente, uno seguía pendiente y dos presentaron incidencias que no se ocultaron:

1. `Recuperar operación manual`: el paso `cmp` compara el SQL actual `operations/manual-mode.sql`, que contiene ADM-00, contra una migración histórica inmutable. Falla por diferencia en línea 33; su prueba PostgreSQL sí pasó. No se reescribió la migración histórica para ocultar la diferencia. Pendiente adaptar esa comprobación de CI a la evolución versionada.
2. `Verificar guardado y corrección de actividad`: pasó SQL/PGlite/PostgreSQL y Chrome; WebKit en Ubuntu agotó 120 segundos esperando el botón Crear clase de la demo. La misma especificación pasó en WebKit sobre macOS en el CI del release y la demo publicada cargó correctamente. No se afirma que el workflow de Ubuntu haya pasado; queda revisar su arranque/compatibilidad de demo.

Estas incidencias no alteraron la publicación ni los datos. No se modificó el código de aplicación validado durante PUB-01.

## Recuperación

Ante un problema posterior, conservar las migraciones aditivas y los asientos nuevos. Preferir una corrección hacia adelante; si se necesita recuperar el frontend, el despliegue anterior de Cloudflare es `375a5d8c`, correspondiente a v0.25.3/6a09a1c. El código de win-api v36 está en el respaldo privado. Validar compatibilidad antes de reabrir.

No repetir Bar, eliminar compensaciones ni restaurar el respaldo sobre cobros posteriores al corte. Una restauración de datos requiere reconciliar las operaciones posteriores y autorización específica.

## Referencias

- Aplicación: https://win-padel-crm.peterlema35.workers.dev
- Commit publicado: https://github.com/peterlema/WIN-PADEL-CRM/commit/8ed46e125faf9b65a4868e542337e2165c2a90ee
- Cloudflare: https://dash.cloudflare.com/450feac3866875078313a892060c6da8/workers/services/view/win-padel-crm/production/builds/22d3fa99-c09d-4e6f-91f8-410c7f8d9732
- CI validado: https://github.com/peterlema/WIN-PADEL-CRM/actions/runs/47262273006
- PR #34: https://github.com/peterlema/WIN-PADEL-CRM/pull/34
- CI manual: https://github.com/peterlema/WIN-PADEL-CRM/actions/runs/47266984599
- CI actividad: https://github.com/peterlema/WIN-PADEL-CRM/actions/runs/47266984565
