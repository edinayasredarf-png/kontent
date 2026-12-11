import {q,tx} from '../db';
import {bodyHash,materialHash} from './context';
import type {EditorialScope} from './runtime';
export function combinedReport(scope:EditorialScope){const reports=scope.reports;return{status:reports.some(r=>r.status==='needs_review')?'needs_review':reports.some(r=>r.status==='unavailable')||!reports.length?'unavailable':reports.some(r=>r.status==='repaired')?'repaired':'passed',issues:reports.flatMap(r=>r.issues),checks:reports.reduce((s,r)=>s+r.checks,0),repairs:reports.reduce((s,r)=>s+r.repairs,0)};}
export async function recordEditorial(scope:EditorialScope,brandId:string,input:string,output:string,units:number){
 const report=combinedReport(scope);
 const [current]=scope.itemId?await q<{meta:Record<string,unknown>}>("select meta from kz_content_items where id=$1 and org_id=$2",[scope.itemId,scope.orgId]):[];
 if(scope.attempt&&current?.meta.generationAttempt!==scope.attempt)throw Error('Попытка создания уже сменилась; устаревшая проверка не сохранена');
 if(scope.outputMeta&&current&&materialHash(output,current.meta)!==materialHash(output,scope.outputMeta))throw Error('Контекст материала изменился во время проверки. Повторите проверку');
 const hash=current?materialHash(output,scope.outputMeta||current.meta):bodyHash(output);
 if(scope.operation==='create'&&scope.itemId&&scope.attempt){const [receipt]=await q<{units:number}>("select abs(w.amount_kop)::int units from kz_wallet_tx w join kz_content_items i on i.meta->>'generationChargeId'=w.id::text where i.id=$1 and i.org_id=$2 and w.org_id=$2",[scope.itemId,scope.orgId]);units=receipt?.units||0;}
 const [run]=await q<{id:string}>("insert into kz_editorial_runs(org_id,brand_id,item_id,operation,status,input_hash,output_hash,context_hash,checks,repairs,units,report) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb) returning id",[scope.orgId,brandId,scope.itemId,scope.operation,report.status,bodyHash(input),hash,bodyHash(scope.context),report.checks,report.repairs,units,JSON.stringify(report)]);
 if(scope.itemId&&(scope.operation==='create'||['passed','repaired'].includes(report.status)))await q("update kz_content_items set meta=(meta-'editorialPending'-'editorialNeedsReview')||jsonb_build_object('editorial',$3::jsonb) where id=$1 and org_id=$2 and body=$4 and ($6::boolean=false or meta->>'generationAttempt' is not distinct from $5::text)",[scope.itemId,scope.orgId,JSON.stringify({...report,bodyHash:hash,runId:run.id}),output,scope.attempt,!!scope.attempt]);
 return{...report,bodyHash:hash,runId:run.id};
}
export async function feedbackEditorial(orgId:string,itemId:string,mode:'accepted'|'rejected'|'example'){
 return tx(async run=>{
  const [item]=await run<{brand_id:string;body:string;meta:Record<string,unknown>}>("select brand_id,body,meta from kz_content_items where id::text=$1 and org_id=$2 for update",[itemId,orgId]);if(!item||!item.body.trim())throw Error('Нет доступного текста');if(item.meta.editorialPending)throw Error('Материал ещё создаётся или проверяется. Дождитесь завершения');
  const hash=materialHash(item.body,item.meta);
  const [last]=await run<{id:string;output_hash:string}>("select id,output_hash from kz_editorial_runs where org_id=$1 and item_id=$2 and (operation='create' or status in ('passed','repaired')) order by created_at desc limit 1 for update",[orgId,itemId]);
  if(last)await run("update kz_editorial_runs set feedback=$3,decided_at=now() where id=$1 and org_id=$2",[last.id,orgId,mode==='rejected'?'rejected':last.output_hash===hash?'accepted':'edited']);
  if(mode==='example'){
   const carousel=item.meta.carousel as {slides?:{title:string;body:string}[]}|undefined;
   const sample=[item.body,...(carousel?.slides||[]).map(s=>s.title+'\n'+s.body)].join('\n\n');
   if(sample.length>12000)throw Error('Образец длиннее 12 000 знаков: сохраните более короткий материал');
   await run("insert into kz_editorial_examples(org_id,brand_id,item_id,body,body_hash) values($1,$2,$3,$4,$5) on conflict do nothing",[orgId,item.brand_id,itemId,sample,hash]);
   await run("delete from kz_editorial_examples where org_id=$1 and brand_id=$2 and id not in (select id from kz_editorial_examples where org_id=$1 and brand_id=$2 order by created_at desc limit 20)",[orgId,item.brand_id]);
  }
  if(mode==='rejected')await run("update kz_content_items set meta=(meta-'qualityApprovedBody'-'qualityApprovedHash')||jsonb_build_object('editorialRejectedHash',$3::text) where id=$1 and org_id=$2",[itemId,orgId,hash]);
  if(mode!=='rejected')await run("update kz_content_items set meta=(meta-'editorialRejectedHash')||jsonb_build_object('qualityApprovedBody',body,'qualityApprovedHash',$3::text) where id=$1 and org_id=$2",[itemId,orgId,hash]);
 });
}
