"use server";
import {requireWriter} from './auth';
import {one,q} from './db';
import {redirect} from 'next/navigation';
import {attachOwnImage} from './item-images';
export async function createCrosspost(_:unknown,f:FormData){
 const c=await requireWriter(),factory=String(f.get('factory')||''),body=String(f.get('body')||'').trim();
 const brand=await one<{brand_id:string}>("select brand_id from kz_factories where id::text=$1 and org_id=$2",[factory,c.org.id]);
 if(!brand||!body||body.length>20000)return {error:'Выберите завод и напишите текст до 20 000 символов'};
 const kind=String(f.get('kind')||'post');if(!['post','article'].includes(kind))return {error:'Выберите формат материала'};
 const file=f.get('image');if(file instanceof File&&file.size>4*1024*1024)return {error:'Изображение должно быть не больше 4 МБ'};
 const channels=f.getAll('channels').map(String);if(!channels.length)return {error:'Выберите каналы'};
 const allowed=await q<{id:string}>("select id from kz_channels where id::text=any($1::text[]) and org_id=$2 and brand_id=$3 and status='active'",[channels,c.org.id,brand.brand_id]);if(allowed.length!==new Set(channels).size)return {error:'Каналы должны принадлежать выбранному бренду'};
 const [item]=await q<{id:string}>("insert into kz_content_items(org_id,brand_id,factory_id,kind,topic,body,status,meta) values($1,$2,$3,$7,$4,$5,'ready',$6::jsonb) returning id",[c.org.id,brand.brand_id,factory,body.split('\n')[0].slice(0,200),body,JSON.stringify({draft:true,channelIds:channels,crossposting:true}),kind]);
 if(file instanceof File&&file.size){const r=await attachOwnImage(c.org.id,item.id,file);if(!r.ok){await q('delete from kz_content_items where id=$1 and org_id=$2',[item.id,c.org.id]);return {error:r.error};}}
 redirect(`/app/crossposting?draft=${item.id}`);
}
