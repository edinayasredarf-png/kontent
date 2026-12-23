import {sourceMedia,type MaterialSource} from "./source-context";
import {loadKb} from "./kb/use";
import {materialHash} from "./editorial/context";
import {one,q} from './db';
const plain=(s:string)=>s.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
export function qualitySignals(text:string,context:string){
 const claims=[...plain(text).matchAll(/\d+(?:[.,]\d+)?\s*(?:%|₽|руб(?:лей|ля)?(?=$|[^а-яё])|миллион\w*|тыс\.?|процент\w*)/gi)].map(m=>m[0]);
 const known=plain(context).toLowerCase().replace(/\s/g,'');
 return [...new Set(claims)].filter(v=>!known.includes(v.toLowerCase().replace(/\s/g,'')));
}
export async function materialQuality(orgId:string,itemId:string){
 const item=await one<{body:string;brand_id:string;meta:Record<string,unknown>;brief:unknown;product:string}>("select i.body,i.brand_id,i.meta,f.brief,f.product from kz_content_items i left join kz_factories f on f.id=i.factory_id and f.org_id=i.org_id where i.id=$1 and i.org_id=$2",[itemId,orgId]);
 if(!item)throw new Error('Материал недоступен');
 const source=item.meta.source as {documents?:{body:string;status:string}[]}|undefined;
 const fingerprint=materialHash(item.body,item.meta);
 const pending=!!item.meta.editorialPending;
 const approved=!pending&&(item.meta.qualityApprovedHash?item.meta.qualityApprovedHash===fingerprint:item.meta.qualityApprovedBody===item.body&&!item.meta.editorial);
 const kb=await loadKb(orgId,item.brand_id);
 const context=JSON.stringify([source,item.brief,item.product,kb?.profile]);
 const unverified=qualitySignals(item.body,context),warnings:string[]=[];
 if(pending)warnings.push('Материал ещё создаётся или проходит итоговую редакторскую проверку');
 if(item.meta.editorialNeedsReview)warnings.push('Автоматическая проверка прервалась; рекомендации можно проверить перед отправкой');
 if(unverified.length)warnings.push(`Проверьте числовые утверждения, которых нет в исходных данных: ${unverified.join(', ')}`);
 const unread=sourceMedia(source as MaterialSource|undefined).filter(m=>m.type==='image'&&!(item.meta.sourceObservations as Record<string,string>|undefined)?.[m.url!]);
 if(unread.length)warnings.push(`Не прочитано изображений источника: ${unread.length}. Их содержание не считается подтверждёнными фактами`);
 if(source?.documents?.some(d=>d.status!=='full'))warnings.push('Не все источники прочитаны полностью');
 const recent=await q<{id:string;body:string;topic:string}>("select id,body,topic from kz_content_items where org_id=$1 and brand_id=$2 and id<>$3 and body<>'' and status in ('ready','published','scheduled') order by created_at desc limit 40",[orgId,item.brand_id,itemId]);
 const normalized=plain(item.body).toLowerCase();
 const duplicate=normalized.length>150&&recent.find(r=>plain(r.body).toLowerCase()===normalized);
 const unwantedDuplicate=!!duplicate&&!item.meta.repeatOf&&!item.meta.repeatParent;
 if(unwantedDuplicate&&duplicate)warnings.push(`Текст совпадает с материалом «${duplicate.topic}»`);
 let review=item.meta.editorial as {status:string;bodyHash:string;issues?:{message:string}[]}|undefined;
 const latest=await one<{report:typeof review}>("select report from kz_editorial_runs where org_id=$1 and item_id=$2 and output_hash=$3 and (operation='create' or status in ('passed','repaired')) order by created_at desc limit 1",[orgId,itemId,fingerprint]);
 if(latest?.report)review={...latest.report,bodyHash:fingerprint};
 const editorialCurrent=review?.bodyHash===fingerprint;
 const rejected=item.meta.editorialRejectedHash===fingerprint;if(rejected)warnings.push('Редактор отметил этот вариант как требующий доработки');
 const editorialRisk=editorialCurrent&&['needs_review','unavailable'].includes(review!.status);
 if(editorialRisk)warnings.push(...(review!.issues||[]).map(i=>i.message));
 if(review&&!editorialCurrent)warnings.push('Текст изменён после автоматической проверки. Проверьте новую версию');
 return{pending,hasText:!!item.body.trim(),review:editorialCurrent?review:undefined,warnings,unverified,approved,requiresReview:!approved&&(pending||!!item.meta.editorialNeedsReview||unverified.length>0||unwantedDuplicate||rejected||editorialRisk||!!review&&!editorialCurrent),sourceCount:source?.documents?.length||0};
}
