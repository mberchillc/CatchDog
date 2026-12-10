import {digest} from './security.js';
// A saved note or screen change does not alter the approved insurance data.
export const emissionSnapshotHash=(record,payload)=>digest(JSON.stringify([record.branch,record.company_id||null,payload.data||{}]));
export const emissionMercantilRiskHash=(record,payload)=>{const data=payload.data||{},keys=['holder_kind','holder_documentType','holder_document','holder_tax','owner_same','vehicle_brand','vehicle_model','vehicle_year','vehicle_version','vehicle_usage','vehicle_gnc','vehicle_tracker','vehicle_postal','vehicle_locality','vehicle_province','payment_method'];return digest(JSON.stringify([record.branch,record.company_id||null,keys.map(k=>data[k]||'')]));};
export function emissionProviderDraft(value){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('DRAFT');
 const allowed=new Set(['action','query','year','vehicle','postal','scheme','gnc','period','installments','product','sex','name','surname','dni','birth','street','number','apartment','cuil','email','phone','activity','iibb','plate','chassis','engine','inspection','n_env','n_rama','n_brand','n_model','n_version','n_use','n_rc','n_adjust','n_province','n_locality','n_holderProvince','n_holderLocality','n_start','n_installments','n_alternative','n_name','n_surname','n_sex','n_cuil','n_iibb','n_pep','n_obligated','n_street','n_number','n_recover','n_action','n_geo','n_query','n_photo','n_file','n_page','n_component','n_nationality','z_env','z_action','z_plan','z_locality','z_infoauto','z_commission','z_package','z_holderLocality','z_name','z_surname','z_sex','z_street','z_number','z_pep','z_obligated','z_laundering','z_over40','z_fuel','z_nationality','z_iva']);
 const result={};for(const [k,v] of Object.entries(value)){if(!allowed.has(k)||typeof v!=='string'||v.length>320||/[\x00-\x1f]/.test(v))throw Error('DRAFT');result[k]=v;}return result;
}

