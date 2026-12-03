# Revisión compartida de pólizas

Desde Pólizas, «Revisar pólizas PDF» abre `/revision-polizas/?pas=<id>`. La página pública es sólo una interfaz vacía. Los datos requieren la sesión del PAS titular o la supervisión autorizada del Superadmin. No contiene carteras ni muestras en los recursos de GitHub.

La importación recibe una muestra JSON previamente preparada, atribuida a un productor, con hasta 100 documentos/pólizas y 3 MB. No lee automáticamente PDF nuevos. Vincular PDF sólo permite consultar originales locales, sin enviarlos a una IA ni guardarlos en el servidor.

El origen preparado y el texto consultable se cifran en R2 privado; las correcciones, notas y opinión se cifran en D1. Cada guardado conserva el estado anterior y la identidad del actor. Una versión desactualizada se rechaza: el usuario conserva su borrador, puede descargarlo y actualizar antes de continuar. Los borradores no se escriben en localStorage.

La migración 0011 es aditiva e idempotente. La API privada asegura la creación de esas dos tablas cuando se usa por primera vez; permite desplegarla sin dejar una ventana entre código y esquema. No altera tablas existentes ni importa pólizas operativas, clientes, comisiones, pagos o datos de compañías.

Para cargar una muestra: entrar como el productor correspondiente, elegir «Cargar muestra preparada» y seleccionar el JSON cuyo `ownerId` coincida con ese perfil. Reintentar el mismo origen no duplica; un origen con distinto contenido exige una nueva referencia. Los datos extraídos deben revisarse antes de cualquier futura incorporación operativa.

Las búsquedas y las revisiones usan información ya extraída y no consumen API de IA. R2 y D1 conservan sus límites y precios de infraestructura. Un motor automático de extracción para archivos nuevos es una etapa separada.
