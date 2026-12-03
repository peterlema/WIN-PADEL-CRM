const messages:Record<string,string>={
 SESSION_INVALID:'La sesión expiró. Volvé a ingresar.',NOT_AUTHORIZED:'Tu usuario no tiene acceso a esta operación de Shop.',
 SHOP_DATA_INVALID:'Revisá los datos y los importes ingresados.',SHOP_CART_INVALID:'Revisá los productos y las cantidades del carrito.',
 SHOP_PRODUCT_INVALID:'La variante no está disponible en Shop. Actualizá el catálogo.',SHOP_CATEGORY_REQUIRED:'Elegí una categoría activa y una subcategoría que le corresponda.',
 SHOP_CATEGORY_IN_USE:'La categoría todavía tiene productos o subcategorías activos.',SHOP_PRICE_REQUIRED:'La variante necesita un precio de venta mayor a cero.',
 SHOP_STOCK_UNKNOWN:'Primero registrá las existencias de esta variante.',SHOP_STOCK_INSUFFICIENT:'No hay stock suficiente. Actualizá antes de confirmar.',
 SHOP_SHIFT_REQUIRED:'Abrí Caja Recepción y actualizá Shop antes de cobrar.',SHOP_QUOTE_STALE:'Cambió el producto o su precio. Volvé a revisar la venta.',
 SHOP_STALE:'Otro empleado cambió este registro. Actualizá antes de editar.',SHOP_STOCK_MANAGED:'El stock y su costo se actualizan desde Inventario.',
 SHOP_REASON_REQUIRED:'Ingresá un motivo de al menos cinco caracteres.',SHOP_REQUEST_REQUIRED:'Actualizá antes de registrar la operación.',
 SHOP_PERIOD_INVALID:'Elegí un período válido de hasta un año.',REQUEST_ID_REUSED:'Esta solicitud ya se usó con otros datos. Revisá el resultado antes de repetir.'
}
export function shopFailure(error:{message:string;code?:string}){
 const code=Object.keys(messages).find(k=>error.message.includes(k))
 const invalid=error.code==='23505'?'Ya existe ese nombre y variante, SKU o código de barras.':['23514','22P02','22003','22007'].includes(error.code||'')?'Revisá las cantidades, fechas e importes.':null
 if(code||invalid)return {status:code==='SESSION_INVALID'?401:code==='NOT_AUTHORIZED'?403:409,body:{error:code?messages[code]:invalid,code:code||'SHOP_DATA_INVALID',outcome:'REJECTED',category:'DOMAIN'}}
 return {status:503,body:{error:'No se pudo confirmar el resultado. Consultá el estado antes de repetir.',code:'SHOP_UNAVAILABLE',outcome:'UNKNOWN',category:'SERVER'}}
}
