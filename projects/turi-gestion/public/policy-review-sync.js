// Serial, versioned saves. A conflict keeps the draft and never retries blindly.
export function createPolicyReviewSync({request,ownerId,batchId,version,onStatus=()=>{},delay=450}){
 let currentVersion=version,pending=null,timer=null,active=null,blocked=null;
 const state=()=>({dirty:!!pending||!!active,blocked,version:currentVersion});
 async function pump(){
  if(blocked)throw blocked;if(active){await active;if(pending)return pump();return;}
  if(!pending)return;const snapshot=pending;pending=null;onStatus('saving');
  active=(async()=>{try{const r=await request('/work/policy-reviews/'+batchId,'POST',{ownerId,expectedVersion:currentVersion,state:snapshot});currentVersion=r.version;onStatus('saved',r);}catch(e){if(!pending)pending=snapshot;blocked=e;onStatus('error',e);throw e;}finally{active=null;}})();
  await active;if(pending)return pump();
 }
 function schedule(value){pending=structuredClone(value);clearTimeout(timer);onStatus('pending');if(!blocked)timer=setTimeout(()=>{timer=null;pump().catch(()=>{});},delay);}
 async function flush(value){clearTimeout(timer);timer=null;if(value)schedule(value);clearTimeout(timer);timer=null;await pump();return state();}
 function dispose(){clearTimeout(timer);timer=null;}
 return {schedule,flush,state,dispose};
}
