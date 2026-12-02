export const expenseCategories=['Artículos de limpieza','Bar / Compras','Inversión / Equipamiento pádel','Inversión / Equipamiento club','Mantenimiento y reparaciones / Gastos menores','Otros gastos']
export const initialReceptionCategory=type=>type==='EVENTO'?'Cancha abierta':type==='GASTO'?expenseCategories[0]:''
