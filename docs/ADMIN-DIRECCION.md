# Administración e inteligencia empresarial

La vista de dirección reutiliza el consolidado de Administración y los reportes de Bar. Las consultas de Finanzas, Actividad, Academia, Bar de empleados y Control conservan sus accesos. Los importes se muestran en pesos argentinos.

| Informe | Contrato vigente | Lectura |
| --- | --- | --- |
| Resumen del club | `ops.admin` | Cobros netos, gastos, retiros y resultado de caja por jornada de cobro. Actividad para WIN por jornada realizada. |
| Comparación por unidad | `ops.admin.categories` y `ops.admin.activity` | Agrupa los totales completos de servidor. El gráfico alterna cobros, gastos y neto por actividad. |
| Reservas y abonos | `ops.admin` | Actividad por tipo con horas registradas. Los cobros corresponden a Canchas, incluida la recepción de anticipos. Ocupación toma la disponibilidad configurada existente. |
| Academia | `ops.admin.academy` | Clases, bruto informado, remuneración, neto WIN, rendiciones y estado de cuenta por profesor. El saldo operativo no es el saldo al cierre del período. |
| Bar | `bar.inventory.finance.snapshot` | Ventas, dinero cobrado, costo informado, margen sobre ventas con costo, gastos, pagos a proveedores, retiros y saldo de los pedidos del período. Identifica costos estimados y faltantes. |
| Shop | `ops.admin.categories` y `shop.cash` | Cobros, gastos y devoluciones del consolidado. El detalle muestra precio, costo congelado e importe por artículo vendido. El contrato de Shop devuelve hasta 500 ventas por consulta. |
| Eventos | `ops.admin.events` y `ops.admin.categories` | Ediciones realizadas, participantes y neto por edición. Cobros y devoluciones por fecha del movimiento. |
| Gastos generales | `ops.admin.categories` y movimientos de Finanzas | Rubros del consolidado clasificados en General. La apertura de movimientos toma el filtro de unidad. |
| Gimnasio | Pendiente de alta | Unidad futura sin totales calculados. |

Períodos Hoy, Semana, Mes, Últimas cuatro semanas y Personalizado. La comparación usa el período equivalente existente o las mismas fechas del año anterior. Si la fuente empieza dentro de la comparación, el gráfico conserva los días respaldados y la variación de período completo queda sin dato. Si el límite del período cae el 29/02, se ajusta al 28/02 del año anterior cuando corresponde. El gráfico diario deja el 29/02 sin comparación para evitar contar dos veces el 28/02. XLSX exporta indicadores con valores numéricos y fechas de ambos períodos, y tablas de la vista con el período filtrado. La exportación CSV de Finanzas conserva el detalle completo que permite el servidor.

## ADM-01

- **Evolución** muestra neto WIN por actividad, cobros netos y gastos en el mismo corte. El usuario puede agrupar por día, semana de lunes a domingo o mes, cambiar la medida del gráfico y seleccionar un tramo para consultarlo. Cuando el filtro es Mes y la comparación cubre un mes entero, se compara con todos sus días, incluso si la cantidad difiere. Los otros grupos usan las fechas alineadas dentro del período y dejan la variación sin dato si falta cobertura. El XLSX incluye fechas, importes, variaciones y cobertura.
- **Ocupación** presenta horas-cancha, capacidad configurada, ocupación física y neto WIN del informe por hora ocupada. Esos indicadores provienen de `ops.admin.occupancy`. El detalle agrupado por jornada y cancha se construye con los intervalos de `ops.admin.resources`, une tramos solapados y conserva la jornada operativa de eventos que pasan de medianoche. Es un desglose de uso documentado. El contrato no incluye capacidad por cancha y tramo, por lo que la pantalla sólo muestra una tasa de ocupación consolidada cuando el servidor dispone de cobertura. El detalle muestra horas y minutos. Los archivos Excel incluyen horas numéricas y permiten exportar tanto los indicadores como el detalle por cancha.
- **Shop** agrega el costo congelado de los artículos de las ventas consultables. El margen y el costo de ventas del período completo requieren un agregado de servidor.
- **Resultados por unidad** presenta en una tabla ordenable el neto por actividad, las ventas generadas informadas, cobros, costos, gastos y márgenes que devuelven los contratos vigentes. Los costos de Bar corresponden a mercadería vendida. En Academia se identifica por separado la remuneración informada. El margen bruto de Bar corresponde a ventas con costo registrado y señala la cobertura en su vista. Se conserva la distinción entre resultado de caja y resultado económico.

El trabajo continúa el panel inicial `7de18ec` sobre la base publicada v0.26.8 (`3fe6efc`). Eventos e Integración conservan sus ramas. La ampliación del resultado económico, la capacidad por cancha y los márgenes con cobertura incompleta quedan en los pedidos de datos de abajo.

## Necesidades para coordinar con Dirección técnica

| Necesidad | Qué debe entregar SQL/API |
| --- | --- |
| Resultado económico del club y de cada unidad | Totales por período y unidad, ingreso devengado, costo de ventas, gastos devengados y asignaciones comunes. Definir tratamiento de devoluciones, egresos de inventario y movimientos sin impacto económico. Bandera de cobertura y conciliación contra caja. Evitar sumar caja y actividad como si fueran ingresos distintos. |
| Shop económico | Venta neta, costo congelado de los artículos vendidos, costos faltantes, devoluciones y margen por fecha de operación. Separar compras y pagos a proveedores. |
| Reservas, abonos y eventos | Clasificación de cobros por origen e identificación separada de anticipos y devoluciones. Entregar cobertura de costos directos por actividad y de ediciones todavía abiertas cuando corresponda. |
| Gastos generales y retiros por unidad | Catálogo de rubros e imputaciones con fecha devengada y fecha pagada. Agregar montos de retiros y proveedores por unidad al contrato consolidado. Las categorías actuales dan cantidades, pero no importes de retiro o proveedor. El importe de proveedores mostrado en el resumen tiene cobertura de Bar. |
| Ocupación por cancha y franja | Devolver calendario de capacidad operativa por cancha, cobertura de horarios, cierres y marcas de intervalos. Definir el numerador y separar horas previstas, liberadas y efectivamente usadas. |
| Gimnasio | Definir operación, catálogo, actividad, cobros, costos y permisos. Incorporarlo al consolidado con su propio código de unidad cuando se apruebe. |

Los cambios de SQL, rutas y contratos requieren una definición coordinada. La integración v0.26.10 reúne el panel y su ampliación sobre v0.26.9 (`4be3360`), con los contratos de lectura vigentes.
