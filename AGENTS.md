# Normas de desarrollo de WIN Gestión

Leer `CLAUDE.md` y aplicar el estándar de interacción de
[`docs/GUARDADO-Y-CIERRE.md`](docs/GUARDADO-Y-CIERRE.md) a toda funcionalidad nueva
o modificada, incluidos formularios fuera de una ventana modal.

- Guardar un editor confirma una sola solicitud, cierra al tener éxito y actualiza
  la vista anterior. Preferir «Guardar y cerrar» para ediciones comunes.
- Cancelar, X, Escape o clic afuera descartan sólo el borrador local. No escriben,
  anulan ni revierten operaciones ya confirmadas.
- El error conserva el editor y sus datos. Nunca cerrar desde `finally`.
- Bloquear duplicados inmediatamente y deshabilitar el cierre mientras se guarda.
  Usar el `Modal` compartido y los mecanismos de transacción existentes; para
  acciones simples está disponible `useActionLock`.
- Un resultado financiero incierto se resuelve con la misma solicitud y los
  controles existentes; no se descarta ni se reenvía como una operación nueva.
- Venta rápida y otras mesas de trabajo continuas permanecen abiertas; se cierra
  su editor o confirmación puntual. Los detalles de consulta se cierran sin escribir.
- No cambiar permisos, validaciones, contratos de API ni cálculos financieros para
  implementar este comportamiento. Probar éxito, error, descarte y doble envío.
- Trabajar en una rama separada y coordinar con Dirección Técnica los archivos
  compartidos y la integración. No dar por publicada una versión sin verificarla.
