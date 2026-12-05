# Multicotizador PAS conectado · 5 de diciembre de 2026

El pedido de Autos puede consultar Mercantil Andina y El Norte, usando únicamente las conexiones de producción verificadas del Productor titular. Superadmin opera desde «Ver como». No existe fallback a las credenciales de otro Productor, Sandbox ni precios simulados.

## Recorrido

1. Guardar marca, modelo, año, código postal y preferencias. Para el circuito conectado: uso particular, sin GNC, consumidor final, persona física titular, sin rastreador ni accesorios declarables y pago por cuponera.
2. Consultar catálogos; elegir versión y localidad exactas en ambas compañías. Mercantil exige elegir condición comercial. El Norte requiere su uso, RC, ajuste, suma asegurada, inicio, cuotas e Ingresos Brutos.
3. Confirmar coincidencia del riesgo y consultar. Las respuestas se conservan cifradas en el pedido, junto con el contexto, referencia de aseguradora, fecha y actor. Se retoman en Cotizaciones.
4. Un rechazo de una compañía no borra la otra. Puede completarse la pendiente sin repetir una cotización ya obtenida. Una respuesta incierta bloquea reenvíos y edición hasta revisar el intento. Nunca se reintenta automáticamente un POST de cotización.
5. Editar y guardar el riesgo conserva la comparación anterior como antecedente y requiere recuperar catálogos para el nuevo riesgo. Se retienen hasta ocho comparaciones anteriores por pedido.

## Lectura de resultados

- Mercantil solicita período de un mes y una cuota, comisión/bonificación elegidas y ajuste cero. El Norte solicita vigencia anual con cuotas e inicio elegidos. Se muestran períodos y sumas por separado, sin ranking automático por cuota.
- Se presentan las alternativas informadas, no una afirmación de equivalencia. Cobertura buscada, granizo y cristales son preferencias: no agregan automáticamente adicionales a las APIs.
- El importe de cuota de El Norte se muestra únicamente si viene identificado en la respuesta. Contado, financiado, prima y suma asegurada son magnitudes distintas. No se convierte el premio total en cuota por inferencia.
- La referencia pública conserva fuentes, fecha de revisión y supuestos. No es una cotización vigente de una aseguradora ni una búsqueda en vivo. Su PDF sigue siendo exclusivamente orientativo.
- No se confirma cobertura, genera inspección, emite póliza ni cobra desde este comparador. El circuito de emisión de cada compañía conserva su revisión y orden propias en Formularios y emisión.

## Implementación y verificación

`worker/multiquote-live.js` reserva la versión antes de consultar y utiliza los adaptadores existentes de producción. Se comprueban sesión, titularidad, conexión, catálogos y referencias devueltas. No devuelve claves, tokens ni AES de la compañía. No requiere migraciones y no modifica pólizas, clientes o trámites anteriores al leer la pantalla.

Pruebas con cuentas y APIs sintéticas: recorrido UI completo, recuperación, edición con antecedentes, acceso por Productor/organización, CSRF, concurrencia, cambio de acceso, respuesta incierta, fallo parcial, procedencia, períodos, importes y XSS. La previsualización local usa almacenamiento en memoria. Las respuestas ficticias de QA nunca forman parte del servicio publicado.
