# Web de clientes Turi Plus

## Recorrido

La web de la diseñadora se incorpora en `/clientes/`. Conserva las páginas, fuentes, ilustraciones y desplegables. La publicidad describe el vínculo comercial con las principales aseguradoras de la región sin fijar una cantidad. Las alternativas se muestran por compañía y provienen de sus respuestas de producción; una referencia orientativa no puede seleccionarse como oferta.

El vehículo se identifica en los catálogos oficiales. Mercantil, El Norte y Zurich se consultan mediante sus adaptadores existentes, con las conexiones del Productor configurado en el servidor. Se separan premio mensual, premio anual y cuotas efectivamente informadas. Cuando una respuesta no confirma la cantidad de cuotas, no se infiere a partir del plan solicitado.

## Contratación digital

La corrección de alcance del 14/12/2026 permite que el cliente confirme una orden de emisión sin una aprobación previa del PAS. `TURI_PUBLIC_ISSUANCE_COMPANIES` habilita explícitamente cada integración que dispone de este circuito: `mercantil,norte`. Zurich conserva su bloqueo de emisión en producción hasta completar la validación de su contrato. Ningún dato de TEST se utiliza para emitir en producción.

La selección crea un expediente atribuido al Productor y conserva la atribución comercial del vendedor. El enlace de propuesta permite iniciar la verificación por correo; el acceso a datos, archivos y órdenes exige además una cookie HttpOnly obtenida con un código de diez minutos. Se limita el envío de códigos y se conserva una sesión de hasta 24 horas. El enlace vence a los siete días.

La identidad, los datos del vehículo, las declaraciones, los catálogos, la inspección y el precio se validan antes de preparar la orden. La confirmación del cliente queda vinculada al contenido, documentos, precio y versión de la orden. Se registra como `customer_self_service`, nunca como una aprobación del PAS. Los controladores privados mantienen su autenticación y aprobación de Productor cuando no son invocados por el controlador público con una capacidad interna y restringida a ese expediente.

Una orden recibida no se muestra como póliza emitida. El número, vigencia y documento final se recuperan de la aseguradora. Una respuesta incierta queda bloqueada para evitar un segundo envío. El pago se realiza directamente a la compañía; no se capturan tarjetas ni se cobra desde Turi.

Mercantil admite en este circuito persona física con DNI, titular del vehículo, consumidor final, uso particular y convenio; el domicilio debe corresponder a la localidad de guarda. Los casos con declaraciones que requieren otro circuito se continúan con el asesor. El Norte usa sus catálogos, confirmación de cobertura y requisitos fotográficos; recibe los originales y vuelve a comprobar la inspección antes de solicitar emisión.

El cliente puede volver, guardar borradores y editar antes de enviar una orden. Los intentos anteriores se conservan cuando se requiere una nueva cotización. Una modificación del cliente por el Productor detiene la autogestión para conciliar versiones. El Productor recibe aviso del envío de una orden y de los pedidos de atención personal.

## Propuesta y atención personal

El PDF preliminar lleva la marca de agua “Esto no es una póliza” en todas las páginas. La modalidad digital explica que falta la confirmación de la aseguradora. La modalidad asistida mantiene la revisión del Productor en hasta dos días hábiles. El documento oficial sólo se ofrece después de verificar la póliza en la compañía.

Los otros productos y los riesgos fuera del alcance de los adaptadores generan consultas reales para el asesor. No se publican cotizaciones de muestra, testimonios ficticios ni confirmaciones de formularios que no se hayan guardado.

## Publicación y comprobaciones

No hay migraciones ni modificaciones masivas de cartera. Los trámites existentes continúan en su modalidad. Las nuevas solicitudes digitales utilizan las tablas cifradas existentes de consultas, expedientes, documentos, clientes y pólizas. Las credenciales se resuelven exclusivamente del lado servidor.

`scripts/build-clientes-host.mjs --out CARPETA_NUEVA` prepara las cinco páginas públicas para `/masturi/` en la web madre. El proceso de contratación permanece centralizado en el dominio de Turi Gestión, de modo que las cookies privadas no se comparten con el hosting de la landing.

Las pruebas usan transportes de aseguradoras simulados, datos sintéticos y almacenamiento aislado. Cubren idempotencia, comparación, selección, conservación de titular/vendedor, aislamiento, verificación por correo, archivos originales, orden final, recuperación, denegación, fallos de red y ausencia de una aprobación ficticia del PAS. Las pruebas en la web publicada deben limitarse a navegación y catálogos: no emitir pólizas ficticias en las cuentas de Daniel.
