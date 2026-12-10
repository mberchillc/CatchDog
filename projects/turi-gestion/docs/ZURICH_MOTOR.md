# Zurich · Automotores
Revisión: 09/12/2026.

El correo de Atención a Canales del 09/12/2026 confirma cotización y emisión de Motor, accesos AEC/PIC para TEST y producción, sin lista de IP. Autoriza únicamente los planes 971 y 2084. Los adjuntos originales y los parámetros de cada sociedad son privados; no se versionan aquí.

## Alcance operativo publicado
- Compañías: configuración individual AEC/PIC y parámetros de la sociedad, cifrados; verificación de cada ambiente por separado.
- Multicotizador: tercera compañía independiente sobre el mismo pedido. Recupera localidades y planes del archivo oficial; consulta el precio mediante CotizarAutomovilStruct en producción.
- Autos usados de uso particular, persona física titular y consumidor final, sin GNC, rastreador ni accesorios; póliza mensual y Estado de Cuenta.
- La versión se identifica por código InfoAuto confirmado por el Productor. Puede tomar el código del catálogo de Mercantil si corresponde a la misma versión; no se infiere un código de un nombre aproximado.
- Solicitud y documentos: el circuito editable de Formularios y emisión admite Zurich. Puede enviar el formulario al cliente y recibir correcciones. La ejecución de EmisionOrdenStruct queda pendiente de ensayo controlado en TEST. No hay órdenes reales automáticas.
- Cartera, cobranzas, siniestros y descarga de póliza no están incluidos en la habilitación recibida ni se anuncian como conectados.

## Verificaciones externas
Los dos WSDL respondieron HTTP 200. TEST respondió HTTP 200 con estado Warning y rechazo de autenticación. Producción respondió OK a cotizaciones del vehículo de ejemplo de la documentación (sin identidad de un cliente); los planes 971 y 2084 devolvieron ocho alternativas cada uno. No se emitieron pólizas.
La comisión 0% que figura dentro del rango del Excel fue rechazada por el servicio. El ensayo con 15%, informado por el propio cuadro comercial, fue aceptado en ambos planes. La verificación técnica usa esa condición; el Productor debe ingresar y revisar la condición comercial de su cotización. No se asumen descuentos.
Las URL de WSDL están intercambiadas en un apartado del PDF de cotización; los hosts se fijan por su entorno nominal y por el documento de emisión concordante. No se toma ninguna URL del navegador o del usuario para enviar accesos.

## Importes y trazabilidad
Premio de vigencia, premio anual, prima proporcional y suma asegurada se conservan separados. Una cantidad de cuotas 0 no se convierte en una cuota ficticia. La respuesta confirma fechas, días y plan de pago efectivo.
CotizarAutomovilStruct no devuelve un presupuesto persistido. Se identifica la operación como «Consulta Turi», sin presentar OrdenID=1 como número de presupuesto o de póliza. Para emitir habrá que validar el circuito específico de emisión.
Las ofertas incluyen coberturas y sumas, franquicia, comentarios y las excepciones de suscripción informadas. Cambiar el riesgo conserva los resultados como antecedente; un resultado incierto bloquea el reenvío.

## Privacidad y configuración
Los accesos están en el registro cifrado de la conexión del Productor. Los parámetros completos se guardan cifrados en R2 y se referencian con huella SHA-256 y ámbito de organización/Productor. No se incluye el Excel comercial en recursos públicos.
Los identificadores de localidad no son únicos entre provincias: la selección usa provincia, identificador y CP. Los campos de precios sólo se llenan con respuesta de Zurich.
Al cambiar accesos, parámetros o código se invalida la verificación correspondiente. La supervisión conserva la atribución del Superadmin y del Productor.
La interfaz se ofrece en todas las vistas PAS. Ningún Productor hereda los accesos de Dani.

## Validación
445 pruebas de regresión, incluyendo ocho específicas de Zurich. Comprobación visual con cuentas y datos ficticios: recuperar parámetros, guardar condiciones, cotizar, regresar a Cotizaciones y retomar el mismo resultado; sin errores de consola.
La comprobación del recorrido publicado y la verificación de la conexión desde Cloudflare deben registrarse al activar el acceso en el perfil titular.

## Comprobación de persistencia · 10/12/2026
La ficha relee y descifra el archivo privado al abrirse, valida su huella y muestra la cantidad de localidades y planes recuperados. El selector de archivo vacío conserva los parámetros. Los accesos guardados están bloqueados para edición hasta seleccionar «Editar accesos AEC/PIC guardados»; verificar sólo consulta los accesos persistidos, sin enviar valores autocompletados por el navegador.

## Preparación de emisión y conector TEST · 10/12/2026
- Nuevo circuito por expediente para recuperar parámetros, cotizar, seleccionar una alternativa y preparar la orden EmisionOrdenStruct.
- El Productor conserva Guardar, Editar, Atrás y Adelante, reenvío al cliente y aprobación final de la planilla.
- Persona física argentina, DNI, titular, consumidor final, auto usado a nafta, particular, sin GNC, rastreador ni accesorios. Estado de Cuenta mensual, condiciones reales recuperadas de la cotización.
- Se conservan por separado datos, archivos, condiciones, revisión, intentos anteriores y atribución del operador. Editar invalida la revisión; el envío exige aprobación vigente y los mismos documentos.
- El conector sólo puede enviar órdenes a TEST. Rechaza producción tanto en la API como en el transporte, antes de efectuar una llamada.
- Se persiste una reserva con referencia externa antes del envío. Timeout, interrupción o respuesta incongruente bloquean la repetición. No se anuncia recuperación automática: debe aclararse con Zurich.
- La respuesta separa solicitud recibida, inspección requerida y referencias de preemisión. No registra pólizas reales ni cobertura por la sola presencia de un número.
- El documento admite DocLink en la respuesta. Falta validarlo y confirmar semántica de preemisión, inspecciones y entrega antes de habilitar producción.
- Pruebas con dobles de servicio y datos ficticios. El ensayo externo sigue pendiente: Zurich rechazó la autenticación TEST aun cuando el alta dice que los accesos sirven para ambos ambientes.

