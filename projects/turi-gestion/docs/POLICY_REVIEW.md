# Revisión compartida de pólizas

Desde Pólizas, «Revisar pólizas PDF» abre `/revision-polizas/?pas=<id>`. La página pública es sólo una interfaz vacía. Los datos requieren la sesión del PAS titular o la supervisión autorizada del Superadmin. No contiene carteras ni muestras en los recursos de GitHub.

La importación recibe una muestra JSON previamente preparada, atribuida a un productor, con hasta 100 documentos/pólizas y 3 MB. No lee automáticamente PDF nuevos. Vincular PDF sólo permite consultar originales locales, sin enviarlos a una IA ni guardarlos en el servidor.

El origen preparado y el texto consultable se cifran en R2 privado; las correcciones, notas y opinión se cifran en D1. Cada guardado conserva el estado anterior y la identidad del actor. Una versión desactualizada se rechaza: el usuario conserva su borrador, puede descargarlo y actualizar antes de continuar. Los borradores no se escriben en localStorage.

La migración 0011 es aditiva e idempotente. La API privada asegura la creación de esas dos tablas cuando se usa por primera vez; permite desplegarla sin dejar una ventana entre código y esquema. No altera tablas existentes ni importa pólizas operativas, clientes, comisiones, pagos o datos de compañías.

Para cargar una muestra: entrar como el productor correspondiente, elegir «Cargar muestra preparada» y seleccionar el JSON cuyo `ownerId` coincida con ese perfil. Reintentar el mismo origen no duplica; un origen con distinto contenido exige una nueva referencia. Los datos extraídos deben revisarse antes de cualquier futura incorporación operativa.

Las búsquedas y las revisiones usan información ya extraída y no consumen API de IA. R2 y D1 conservan sus límites y precios de infraestructura. La carga de archivos nuevos se describe a continuación; no utiliza OCR ni una API de IA.

## Cartera y clientes consolidados

`/work/overview` conserva sus colecciones operativas y agrega `portfolio`: una consulta que reúne fichas y documentos por Productor, compañía y número de póliza. Los endosos y las fuentes quedan accesibles desde la misma póliza. No inserta pólizas ni confirma su vigencia con la aseguradora. Si coincide con una ficha manual, se conserva esa ficha y se señalan las diferencias de fechas. Los registros en Históricos no reaparecen por tener un PDF coincidente.

Inicio, Pólizas y Clientes utilizan esta consulta. El total incluye todas las pólizas registradas; las fechas informadas, los conflictos y la revisión se presentan por separado. Los vencimientos sólo toman fechas completas, sin contradicciones y dentro del período indicado. Una prórroga documentada se señala para confirmar. Un origen privado no disponible produce una advertencia de consulta parcial y el indicador no muestra un total definitivo menor.

Los clientes de documentos aparecen como fichas editables. Guardarlas es una acción explícita: crea una ficha CRM cifrada con identidad, contacto, notas y relación, vinculada a las referencias del lote. La versión del origen y la sesión se comprueban también en la escritura, y el identificador estable impide repetir el alta. No registra consentimiento comercial por inferencia, no crea pólizas ni reescribe clientes existentes. Los vínculos por identidad o nombre se mantienen dentro de la misma cartera y no fusionan documentos de identidad contradictorios.

La revisión muestra el total consolidado y el tamaño del lote por separado. Los enlaces con `batch` y `policy` abren el documento exacto. Las correcciones guardadas se reflejan al actualizar la cartera; las fichas manuales conservan prioridad. Los PDF nuevos se reciben por compañía y permanecen fuera de la cartera consolidada hasta confirmar su revisión.


## Carga de PDF por compañía del 9 de diciembre

Desde Pólizas, «Cargar PDFs por compañía» abre diez cajas: Mercantil Andina, Zurich Argentina, La Segunda, Federación Patronal, Sancor Seguros, ATM, Río Uruguay Seguros, Woranz, El Norte y San Cristóbal. También se accede desde la revisión de pólizas, incluso con cartera vacía. Las ocho compañías de los originales de referencia se completan con El Norte y San Cristóbal.

Cada tanda admite hasta 100 PDF en total, con 10 MB por archivo, distribuidos entre cajas. Se procesan secuencialmente en el navegador con el PDF.js ya incluido en Turi. Se lee exclusivamente texto hasta la página cinco. Un archivo sin texto, protegido, inválido o identificado como otra compañía queda señalado sin crear datos ficticios.

Se detectan candidatos básicos sólo cuando hay etiquetas explícitas y un valor inequívoco: número, endoso, sección, inicio, fin y emisión. Los candidatos no se confirman automáticamente. Personas, importes, plan de pago y riesgos tienen espacios de revisión; no se presume que tomador, asegurado o beneficiario coincidan. La lectura no es una extracción completa de todas las cláusulas y coberturas.

«Guardar lote para revisar» envía sólo el texto, referencias y candidatos al espacio privado del Productor. Los originales no se suben ni se eliminan del equipo. Los lotes se separan por compañía y, si corresponde, por tamaño de texto. El índice privado por SHA-256 evita incorporar el mismo PDF de nuevo incluso dentro de otro lote. Los reintentos del mismo origen son idempotentes.

El nuevo índice work_policy_review_document_index se crea de forma aditiva. Recupera las referencias de fuentes anteriores sin cambiar sus revisiones. La reserva del lote y su índice son atómicos, con controles de sesión, propietario y duplicados. No se guardan archivos, nombres, datos o claves en recursos públicos ni almacenamiento local del navegador.

Los lotes nuevos quedan pendientes: no aumentan la cartera, clientes o vencimientos hasta que el Productor complete los campos obligatorios e identifique al tomador y confirme la revisión. Las muestras anteriores conservan su comportamiento y sus correcciones.

La lectura local no consume una API de IA. Texto y revisiones utilizan el almacenamiento privado y los límites de infraestructura existentes.
