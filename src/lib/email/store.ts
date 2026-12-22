import {tx} from "../db";
import {normalizeDesign,designBody,type EmailDesign} from "./design";
export async function storeEmailDesign(orgId:string,id:string,version:string,input:EmailDesign,subject:string,preheader:string){
if(JSON.stringify(input).length>400000)throw Error("Письмо слишком большое");const d=normalizeDesign(input);const body=designBody(d);d.sourceBody=body;
 const ids=[...new Set((JSON.stringify(d).match(/\/api\/assets\/([a-f0-9-]{36})/gi)||[]).map(x=>x.split("/").pop()))];
 return await tx(async run=>{const [current]=await run<{brand_id:string;status:string;meta:Record<string,unknown>;version:string}>("select brand_id,status,meta,updated_at::text version from kz_content_items where id::text=$1 and org_id=$2 and kind='email' for update",[id,orgId]);
 if(!current||current.version!==version)throw Error("Письмо изменилось в другой вкладке. Скопируйте HTML и обновите страницу перед сохранением");
 if(current.meta.editorialPending||!["idea","approved","ready","failed","rejected"].includes(current.status))throw Error("Письмо сейчас нельзя редактировать");
 if(ids.length){const assets=await run("select id from kz_assets where id=any($1::uuid[]) and org_id=$2 and brand_id=$3",[ids,orgId,current.brand_id]);if(assets.length!==ids.length)throw Error("Изображение должно принадлежать этому бренду");}
 if(subject.trim().length<3)throw Error("Укажите тему письма (от 3 символов)");
 const old=(current.meta.email||{}) as Record<string,unknown>;
 const [r]=await run<{version:string}>("update kz_content_items set body=$3,meta=meta||jsonb_build_object('email',$4::jsonb),updated_at=now() where id::text=$1 and org_id=$2 returning updated_at::text version",[id,orgId,body,JSON.stringify({...old,subject:subject.trim().slice(0,120),preheader:preheader.slice(0,180),design:d})]);return {version:r.version,design:d};});
}
