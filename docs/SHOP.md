# Shop y Caja Recepción

Shop comparte el catálogo win_products (unidad SHOP) y mantiene categorías/subcategorías, variantes por marca/talle/color, SKU, código de barras y stock independientes del Bar.

## Operación

1. Entrar como Administración, Gerencia o Recepción con permiso de caja.
2. Shop → Configuración Shop: crear categorías y, opcionalmente, subcategorías.
3. Productos: cargar cada variante, precio público y stock real. Costo y mínimo son opcionales. Una cantidad sin confirmar impide vender.
4. Inventario: registrar mercadería recibida. Sólo Administración puede ajustar existencias, con motivo y auditoría.
5. Venta rápida: agregar variantes, elegir efectivo o transferencia, revisar y confirmar. Requiere Caja Recepción abierta.

Caja Shop muestra su detalle de ventas y movimientos; su efectivo y transferencias pertenecen a Caja Recepción. No abre ni cierra otra caja. El acceso + Shop de Recepción abre la venta con productos. Caja Bar permanece independiente.

## Integridad

Una transacción bloquea caja y variantes, valida stock/precios, guarda snapshots de precio/costo, registra una venta, descuenta stock y llama una vez a win_cash_entry. La solicitud original permite recuperar una respuesta incierta sin un segundo cobro. Historial de Recepción clasifica estos movimientos como Venta Shop antes de filtrar.

No se crean productos, precios, stock ni movimientos de ejemplo en producción. La demo usa una base descartable y puede probarse sin afectar datos reales. El módulo no incluye un circuito de devoluciones/cambios de prendas, descuentos, cuenta corriente ni fotografías.

## Verificación

npm run test:shop valida SQL, permisos, stock, snapshots y recuperación. Con SHOP_TEST_DATABASE_URL ejecuta además ventas concurrentes sobre PostgreSQL. playwright.shop.config.js valida Recepción en Chrome escritorio y Safari móvil con SQL de demo, carga del catálogo, efectivo, transferencia y caja compartida. Se ejecutan regresiones de demo, Recepción, importes y tipado de Edge Function.
