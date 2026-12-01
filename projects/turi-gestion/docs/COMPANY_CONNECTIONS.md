# Conexiones prioritarias del piloto

Revisión: 01/12/2026. El catálogo incorpora El Norte sin quitar las quince compañías anteriores. Once fichas tienen guía y configuración; cada PAS conserva hasta quince conexiones. El orden indica prioridad de trabajo.

| Compañía | Evidencia técnica | Canal para avanzar |
| --- | --- | --- |
| Mercantil Andina | TEST permite cartera y el ensayo de Automotores. Producción dispone de configuración cifrada separada y consultas con verificación del productor; emisión de producción deshabilitada. La operación real requiere validar las credenciales emitidas para cada PAS. | [Portal API y FAQ](https://apiportal.mercantilandina.com.ar/faqs), des-api@lamercantil.com.ar. |
| El Norte | Autenticación y pólizas vigentes de Sandbox, limitadas al código del productor. La API confirma la atribución antes de mostrar los registros. Cotización, solicitud y producción se validan por separado. | [Documentación oficial B2B](https://documenter.getpostman.com/view/51452636/2sBXwmRYTr), portal PAS de El Norte. |
| Experta | Documentación de Autos, test, cartera y Novedades. Autos y Novedades tienen autenticaciones diferentes. | [Autos API](https://autos-developers.apiexperta.com.ar/docs/APIS-DOCS/Autos-API/), [pedido de credenciales de Novedades](https://autos-developers.apiexperta.com.ar/docs/APIS-DOCS/Novedades-API/pedido-credenciales/index.html), soporte-autos-api@experta.com.ar. |
| San Cristóbal | Canal B2B identificado. Documentación, alcance y permiso para Turi pendientes. | Soporte B2B facilitado por Mauro: soporteb2b@sancristobal.com.ar. [Referencia oficial de B2B](https://www.sancristobal.com.ar/institucional/automotor-refacturacion-mensual-canal-b2b). |
| Federación Patronal | Sandbox y autenticación publicados. Habilitación de sistemas externos sujeta a aprobación. | [Documentación de autenticación](https://api-sandbox.fedpat.com.ar/documentacion-autenticacion.html) y ejecutivo del PAS. |
| Provincia | PS2 anuncia servicios web de integración y APIs. La especificación del producto y las credenciales deben habilitarse para el PAS. | [PS2](https://ps2.provinciaseguros.com.ar/) y ejecutivo. |
| Allianz | Especificación WS de documentos, versión 2.0 de octubre de 2023: pólizas y certificados. Confirmar vigencia, acceso y otros servicios. | [Especificación oficial](https://marketing.allianz.com.ar/EspecificacionesWS.pdf), soportews@allianz.com.ar. |
| Zurich | Portal técnico de APIs de Argentina identificado; productos y permisos requieren acceso. | [Portal argentino de prueba](https://www.api-test.zurich.com.ar/apis) y ejecutivo. |
| La Segunda | Portal de agencias. Especificación API y habilitación de Turi pendientes de confirmación. | [Portal](https://app-launcher.papps.lasegunda.com.ar/) y ejecutivo/mesa de agencias. |
| Rivadavia | Canal de productores. Especificación y permiso API pendientes de validación. | [Productores](https://www.mutualrivadavia.com.ar/productores) y ejecutivo. |
| Sancor | Portal Intermediarios y herramientas PAS. Contrato API de Argentina y acceso para Turi pendientes. | [Herramientas PAS](https://www.sancorseguros.com.ar/pas) y ejecutivo. |

Las páginas públicas y la documentación permiten preparar la integración. Cada operación concreta requiere credenciales, permisos y pruebas con atribución al PAS. Las credenciales o tokens publicados como ejemplo en documentación no se precargan ni utilizan para la cartera del piloto.

## Recorrido en Turi

1. Compañías muestra las once fichas aunque la cuenta todavía no haya registrado un código. Las demás compañías ya registradas siguen disponibles debajo.
2. Configurar API de prueba permite guardar el código PAS obligatorio en la primera carga, CUIT opcional y, cuando estén disponibles, usuario y contraseña del portal.
3. El apartado API recibe los datos técnicos habilitados para cada servicio. La coincidencia con el acceso del portal debe confirmarla la compañía.
4. Guardar configuración cifra los datos en la conexión del titular. Los campos vacíos conservan lo guardado; reemplazar usuario/contraseña o Client ID/Secret requiere completar el par.
5. Mercantil permite verificar TEST y, en un apartado separado, guardar y consultar producción. El Norte permite guardar y verificar Sandbox: autentica desde el servidor y consulta Autos o Motos, veinte pólizas por página. El resto conserva estado pendiente mientras se valida su conector.

## El Norte: alcance comprobable

La consulta usa únicamente el host oficial de Sandbox, OAuth B2B y el endpoint POST de pólizas vigentes. El servidor impone IntTipo=4 y el código PAS guardado. Si un registro corresponde a otro productor, se rechaza toda la respuesta. Una lista vacía confirma autenticación, pero no acredita atribución. Las credenciales y los tokens no vuelven al navegador; los resultados no se importan a la cartera real.

El token se reutiliza por credencial con vencimiento acotado y una sola renovación ante rechazo. La verificación persiste cifrada con el código y la huella de credenciales. Cambiar API o código invalida su evidencia; cambiar sólo el acceso del portal la conserva. Sesión, titular, versión y autoría se vuelven a comprobar al terminar la llamada al proveedor.

Según la documentación, las cotizaciones de Sandbox son simuladas, no se guardan en la base de la compañía y devuelven el número ficticio 1000. Confirmar ese número es un ensayo permitido; no demuestra que una póliza real haya sido emitida ni habilita producción.

El CUIT del titular del piloto se completó por correo con Mercantil. Los identificadores y códigos reales no se incorporan al código fuente, al catálogo público ni a fixtures de prueba.

## Protección y compatibilidad

Los datos se almacenan en el payload cifrado existente de pilot_connections, ligados a organización, productor, compañía y versión. No se aplican migraciones ni se actualizan automáticamente las conexiones o expedientes de Daniel.

La lectura del titular devuelve código enmascarado e indicadores de campos guardados; permite editar su CUIT. Al elegir un productor en Cartera o Ver como PAS, el Superadministrador abre la misma aplicación del productor: mismas secciones, fichas, botones y formularios, incluida Configurar API de prueba. Una barra exterior identifica la cuenta supervisada y permite cambiar de PAS o volver a Superadmin.

El Superadmin tiene acceso operativo al perfil PAS seleccionado: puede guardar conexiones, gestionar registros y ejecutar las pruebas implementadas. Los datos conservan al productor titular; la auditoría, las revisiones y los eventos de archivo registran al administrador real. Se valida la sesión del Superadmin y el PAS activo de la misma organización; las conexiones conservan cifrado, CSRF y control de versión. No se crean sesiones PAS. Las lecturas personales de notificaciones permanecen separadas. Los cambios de contraseña y seguridad de cuenta siguen su flujo específico de autenticación.

Los registros de auditoría no contienen valores de credenciales, CUIT o códigos PAS.

Las escrituras comprueban origen, CSRF, permisos, sesión vigente, límite por cuenta y control de versión. Un cambio de permisos o revocación antes de la escritura impide guardar. El guardado de configuración no efectúa llamadas externas. Los endpoints de proveedor no se toman de campos del navegador.

Cambiar el código PAS o los datos API invalida la autenticación de QA. Modificar sólo el acceso al portal conserva la validación existente de Mercantil. Reemplazar un código mediante la pantalla anterior conserva las credenciales cifradas y deja la conexión pendiente de revalidación.

Validación automatizada: 312 pruebas con identidades y respuestas sintéticas. Incluyen cifrado, aislamiento, concurrencia, revocación durante la consulta, once fichas, respuestas tardías, campos de Sandbox y supervisión con atribución al actor real. Las comprobaciones reales por PAS se registran en la continuidad privada; el catálogo no acredita por sí solo una conexión.
