# ATM · primera integración en Desarrollo

Fuente oficial autenticada: https://docs.atmseguros.com.ar/proyecto/middleware_soap, capítulos 1, 7 y 8. El acceso documental identifica al titular; sus credenciales son distintas de las usadas por la API de Desarrollo.

Comprobado el 4/12/2026: el servicio REST de vendedores respondió correctamente y coincidieron el usuario, el vendedor de diez dígitos y el titular previsto. La consulta de planes de Autos devolvió cinco planes. La descripción WSDL se recuperó correctamente. Estas verificaciones no emiten ni modifican pólizas.

El conector publicado usa exclusivamente `https://wsatm-dev.atmseguros.com.ar`: POST `/api/v1/ws_vendedores` con JSON `usuario`/`password`, y GET `/api/v1/get_plans` con `usa`, `vendedor`, `seccion` (3 Autos, 4 Motos). Conserva los ceros iniciales del vendedor. El código PAS corto se guarda aparte. Desarrollo funciona de lunes a viernes, de 8 a 18 según ATM.

La ficha guarda las credenciales cifradas con el mecanismo existente y las vincula al PAS. La verificación queda ligada al usuario, contraseña, vendedor y código PAS actuales. Si cambian, se invalida; versiones y sesión se vuelven a comprobar antes de guardar o mostrar resultados. La supervisión conserva la identidad real del Superadmin. El navegador no recibe claves guardadas, listas de otros vendedores ni errores crudos del proveedor.

Próximos servicios: cotización SOAP y su normalización, solicitud/propuesta, inspecciones, documentos y pagos. Requieren integrar sus pantallas y validaciones. Los catálogos de vehículos y parámetros se publican por FTP según el capítulo 12. Producción tiene credenciales separadas y requiere una verificación específica. No se habilitan emisión, pagos ni consultas de datos personales desde esta primera integración.
