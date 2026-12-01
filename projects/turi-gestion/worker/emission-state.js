import {digest} from './security.js';
// A saved note or screen change does not alter the approved insurance data.
export const emissionSnapshotHash=(record,payload)=>digest(JSON.stringify([record.branch,record.company_id||null,payload.data||{}]));
export const emissionMercantilRiskHash=(record,payload)=>{const data=payload.data||{},keys=['holder_kind','holder_documentType','holder_document','holder_tax','owner_same','vehicle_brand','vehicle_model','vehicle_year','vehicle_version','vehicle_usage','vehicle_gnc','vehicle_tracker','vehicle_postal','vehicle_locality','vehicle_province','payment_method'];return digest(JSON.stringify([record.branch,record.company_id||null,keys.map(k=>data[k]||'')]));};
export function emissionProviderDraft(value){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('DRAFT');
 const allowed=new Set(['action','query','year','vehicle','postal','scheme','gnc','period','installments','product','sex','name','surname','dni','birth','street','number','apartment','cuil','email','phone','activity','iibb','plate','chassis','engine','inspection']);
 const result={};for(const [k,v] of Object.entries(value)){if(!allowed.has(k)||typeof v!=='string'||v.length>320||/[\x00-\x1f]/.test(v))throw Error('DRAFT');result[k]=v;}return result;
}
