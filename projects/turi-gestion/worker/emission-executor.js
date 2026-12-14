import {companySessionGuard} from './company-setup.js';
import {emissionSnapshotHash} from './emission-state.js';
import {NOW} from './security.js';

// The public controller constructs this scoped capability after checking the
// proposal token and email verification. No HTTP field can select a principal,
// manufacture a PAS approval or replace the controller's database guard.
export function emissionExecutor(u,r,H){
 const grant=H.customerExecution;
 if(grant){
  const matches=actor=>actor?.role==='customer'&&actor.id===grant.principal.id&&actor.tenant_id===r.tenant_id&&grant.caseId===r.id&&grant.ownerId===r.owner_id;
  return {customer:true,matches,guard:()=>grant.guard,approval:p=>{
   const v=p.customerSelfService?.validation;
   return v&&v.expiresAt>NOW()&&v.dataHash===emissionSnapshotHash(r,p)?v:null;
  }};
 }
 return {customer:false,matches:actor=>actor?.role==='producer'&&actor.id===r.owner_id&&actor.tenant_id===r.tenant_id,guard:actor=>companySessionGuard(actor),approval:p=>p.finalApproval};
}
