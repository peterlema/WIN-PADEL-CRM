# Bar: Productos y Finanzas — v0.26.0

## Uso diario

Administración entra al Bar y abre **Stock y precios**. **+ Nuevo producto** permite nombre, presentación, categoría/subcategoría, precio, costo real o estimado, control de stock, conteo inicial, mínimo, estado y observaciones. **+ Nueva categoría** permite categorías principales y subcategorías sin catálogo fijo; se pueden editar, ordenar y desactivar.

Un producto preparado puede venderse sin inventario ni recetas. El costo y la categoría son opcionales. Desconocido se conserva como NULL, no como cero. Los borradores admiten nombre/precio pendientes y no se ofrecen en Venta rápida. Un producto activo sin borrador requiere nombre y precio positivo para vender; si controla inventario, también requiere stock contado y suficiente. No se exigen códigos, proveedores ni ingredientes.

Los formularios tienen Guardar y Cancelar. X, Escape y clic fuera descartan el borrador sin guardar. La tabla reutiliza AdminReportUI: búsqueda, orden, páginas, columnas opcionales y detalles. El personal operativo conserva su consulta y venta autorizadas; no ve las funciones administrativas ni costos.

Para productos de reventa con compras recibidas se conserva el costo promedio ponderado y el circuito de compras/conciliación existente. No se sobrescribe desde el formulario de producto. Para preparados o inventario inicial se puede corregir el costo real/estimado para las ventas futuras. Cambiar el control de stock requiere saldo cero; no borra movimientos anteriores.

## Finanzas y Caja Bar

**Finanzas** abre en Hoy, con Ayer, últimos 7 días, mes y período personalizado. Conserva el período al volver a la pestaña. Distingue ventas netas por fecha de entrega, cobros netos por fecha de dinero, cobros de deudas anteriores y saldos actuales de las ventas del período. Muestra efectivo, transferencias y tarjetas por separado, gastos, proveedores y retiros.

COGS y rentabilidad se calculan con los snapshots originales de cada línea. Si falta algún costo, el total de ganancia/margen se presenta como incompleto, junto al costo conocido y las unidades desconocidas. La ganancia bruta no es utilidad neta. Los reintegros financieros reducen facturación; no deshacen por sí mismos la entrega ni el costo de mercadería vendida. Las anulaciones se excluyen de venta, unidades y costo vendido. El reparto de devoluciones entre productos conserva centavos exactos.

Los arqueos muestran fondo, ingresos/egresos en efectivo, retiros, efectivo esperado, contado, diferencia y responsables. Las transferencias no integran efectivo físico. Los turnos pueden cruzar medianoche y se muestran completos; los cierres conservan su snapshot. No se crea otra caja.

El resumen por producto admite orden, búsqueda, filtro y agrupación por categoría. Un gráfico pequeño muestra unidades entregadas. Las categorías y subcategorías se guardan en ventas nuevas; las anteriores sin ese snapshot dicen **Sin categoría histórica**, sin asignarles categorías actuales como si fueran históricas.

## Correcciones auditadas

Desde el detalle de movimientos, Administración puede corregir un medio de cobro o anular un gasto/retiro del turno abierto. Se compensa el registro original y se registra el reemplazo, sin borrarlo. Las devoluciones se limitan a lo cobrado por ese medio y a la venta neta restante. Anular una venta revierte los cobros restantes y cancela su deuda; reintegra stock sólo si se confirma expresamente que la mercadería no fue entregada. No se vuelve a anular una venta con devoluciones parciales: se revisan sus devoluciones.

La operación requiere Caja Bar abierta, motivo, actor, bloqueo e identificador idempotente. Los registros de compensación, movimientos y auditoría son inmutables. El journal existente permite consultar/reintentar la misma solicitud ante una respuesta incierta. Los saldos de cuentas privadas incluyen las compensaciones. No se activa ningún descuento para empleados ni se cambian condiciones de cuentas.

## Validación y publicación

`npm run test:bar-products-finance` valida catálogo, permisos, costo nulo/estimado, snapshots, stock y caja únicos, correcciones, devoluciones, anulación de pendientes, saldos privados, compras y promedio ponderado. Con `BAR_FINANCE_TEST_DATABASE_URL` prueba además concurrencia de la última unidad y corrección del mismo requestId en PostgreSQL 17. Las pruebas de pantalla usan SQL real en la demo descartable, con Chromium 1280×800 y Safari móvil. Se ejecutan regresiones de importes, caja, cuentas privadas, demo, Shop, Calendario y Administración.

La migración genera categorías exclusivamente desde los nombres ya usados; no crea productos, costos, cantidades, ventas ni pagos ficticios en producción. Bar sigue separado financieramente de Recepción y Shop. Los nuevos campos no reclasifican operaciones históricas.
