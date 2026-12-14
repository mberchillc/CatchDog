import {readFile,writeFile,mkdir,copyFile,cp} from 'node:fs/promises';
import path from 'node:path';
const index=process.argv.indexOf('--out');if(index<0||!process.argv[index+1])throw Error('Indicá una carpeta nueva con --out.');
const root=path.resolve(process.argv[index+1]),site=path.join(root,'masturi');
await mkdir(root,{recursive:false});await mkdir(site);await cp('public/clientes/assets',path.join(site,'assets'),{recursive:true});
for(const name of ['index.html','seguros.html','auto.html','moto.html','asistencias.html']){
 let html=await readFile('public/clientes/'+name,'utf8');
 html=html.replace('<html lang="es-AR"','<html lang="es-AR" data-api-base="https://turi-gestion-dev.pages.dev"').replaceAll('/clientes/assets/','/masturi/assets/');
 for(const asset of ['customer-proposal-pdf.js','vendor/pdf-lib.min.js'])html=html.replaceAll('/'+asset,'/masturi/'+asset);
 const canonical='https://www.turi.com.ar/masturi/'+(name==='index.html'?'':name);html=html.replace('</head>','<link rel="canonical" href="'+canonical+'">\n</head>');
 await writeFile(path.join(site,name),html);
}
await copyFile('public/customer-proposal-pdf.js',path.join(site,'customer-proposal-pdf.js'));await mkdir(path.join(site,'vendor'));await copyFile('public/vendor/pdf-lib.min.js',path.join(site,'vendor/pdf-lib.min.js'));
await writeFile(path.join(root,'INSTALACION.txt'),'TURI PLUS · Web de clientes\n\nSubir la carpeta masturi dentro de la web madre, conservando una copia de la versión anterior. La ruta prevista es https://www.turi.com.ar/masturi/.\n\nLa cotización, los datos privados y las credenciales permanecen en Turi Gestión. Este paquete no contiene credenciales ni una base de datos. Las solicitudes de contratación abren un enlace personal en Turi Gestión para confirmar el correo, completar requisitos y consultar la emisión.\n\nComprobar desde el hosting: navegación, contactos, catálogos, propuesta y continuidad de la solicitud. No usar datos ficticios para solicitar una póliza real.\n\nMercantil y El Norte disponen del recorrido de contratación habilitado para los casos admitidos. Zurich cotiza; su emisión real continúa pendiente de validación con la compañía. Los otros productos se derivan a un asesor.\n');
console.log('Paquete de clientes preparado en '+root);
