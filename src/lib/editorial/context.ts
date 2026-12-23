import {createHash} from 'node:crypto';
import {one,q} from '../db';
import {kbBlock} from '../kb/use';
import {cleanProfile,cleanStyle} from '../kb/types';
import {cleanSettings,styleBlock} from '../postsettings';
import {sourcePrompt,sourceMedia,type MaterialSource} from '../source-context';
import {EDITORIAL_RULES} from './runtime';
import {STYLES} from '../studio-catalog';
export const bodyHash=(text:string)=>createHash('sha256').update(text).digest('hex');
export const materialHash=(body:string,meta:Record<string,unknown>)=>bodyHash(JSON.stringify({body,carousel:meta.carousel,poll:meta.poll,email:meta.email,guide:meta.guide,seo:meta.seo,infographic:meta.infographic,variants:meta.variants,...(meta.crossposting?{crossSettings:meta.crossSettings,crossMedia:meta.crossMedia,crossVideo:meta.crossVideo}:{}),source:meta.source,requirements:meta.requirements,audience:meta.audience,voice:meta.voice}));
interface ContextRow{id:string;brand_id:string;kind:string;topic:string;hook:string;body:string;meta:Record<string,unknown>;name:string;description:string;audience:string;tone:string;rules:Record<string,unknown>;brief:unknown;product:string;niche:string;profile:unknown;style:unknown}
async function compose(orgId:string,i:ContextRow,editing=false){
 const examples=await q<{body:string}>("select body from kz_editorial_examples where org_id=$1 and brand_id=$2 order by created_at desc limit 3",[orgId,i.brand_id]);
 const profile=cleanProfile(i.profile),style=cleanStyle(i.style),settings=cleanSettings(i.brief),source=i.meta.source as MaterialSource|undefined;
 const knowledge=kbBlock(profile,style,i.topic),sources=sourcePrompt(source,48000,i.topic);
 const voice=typeof i.meta.voice==='string'?STYLES[i.meta.voice]?.hint:'';
 const context=[EDITORIAL_RULES,`БРЕНД: ${i.name}\nОписание: ${i.description}\nАудитория: ${i.audience}\nТон: ${i.tone}\nПравила бренда: ${JSON.stringify(i.rules)}\nПродукт: ${i.product||''}\nНиша: ${i.niche||''}`,knowledge,`НАСТРОЙКИ ЗАВОДА:\n${styleBlock(settings,i.kind,String(i.meta.postType||''))}`,`КОНКРЕТНЫЙ МАТЕРИАЛ:\nФормат: ${i.kind}\nТема: ${i.topic}\nХук (не обязательная дословная первая строка): ${i.hook}\nЗадание и настройки автора: ${JSON.stringify({requirements:i.meta.requirements,audience:i.meta.audience,voice:voice||i.meta.voice,rubric:i.meta.rubric,refText:i.meta.refText})}`,editing&&i.body?`ТЕКУЩИЙ МАТЕРИАЛ ЦЕЛИКОМ (для связности правки; не источник новых фактов):\n${i.body}`:"",sources,`НАБЛЮДЕНИЯ ПО ИЗОБРАЖЕНИЯМ (визуальная модель может ошибаться; не заменяют исходный документ): ${JSON.stringify(i.meta.sourceObservations||{})}`,
 sourceMedia(source).some(m=>m.type==='image'&&!(i.meta.sourceObservations as Record<string,string>|undefined)?.[m.url!])?'Часть изображений не прочитана визуальной моделью. Не утверждай, что знаешь их содержание; используй подтверждённый текст и укажи ограничение при необходимости.':'',examples.length?`ОДОБРЕННЫЕ ПРИМЕРЫ МАНЕРЫ (не источник фактов):\n${examples.map(e=>e.body).join('\n---\n')}`:''].filter(Boolean).join('\n\n');
 return{item:i,context,parts:[knowledge,sources,sourcePrompt(source)],contextHash:bodyHash(context),profile,style};
}
export async function materialEditorial(orgId:string,itemId:string,operation:'create'|'edit'='edit'){
 const i=await one<ContextRow>(`select i.id,i.brand_id,i.kind,i.topic,i.hook,i.body,i.meta,b.name,b.description,b.audience,b.tone,b.rules,f.brief,f.product,f.niche,k.profile,(coalesce(k.style,'{}'::jsonb)||coalesce(k.style_manual,'{}'::jsonb)) style from kz_content_items i join kz_brands b on b.id=i.brand_id and b.org_id=i.org_id left join kz_factories f on f.id=i.factory_id and f.org_id=i.org_id and f.brand_id=i.brand_id left join kz_brand_kb k on k.brand_id=i.brand_id and k.org_id=i.org_id where i.id::text=$1 and i.org_id=$2`,[itemId,orgId]);
 if(!i)throw Error('Материал недоступен');return compose(orgId,i,operation==='edit');
}
export async function factoryEditorial(orgId:string,factoryId:string){
 const i=await one<ContextRow>(`select '' id,f.brand_id,'post' kind,'' topic,'' hook,'' body,'{}'::jsonb meta,b.name,b.description,b.audience,b.tone,b.rules,f.brief,f.product,f.niche,k.profile,(coalesce(k.style,'{}'::jsonb)||coalesce(k.style_manual,'{}'::jsonb)) style from kz_factories f join kz_brands b on b.id=f.brand_id and b.org_id=f.org_id left join kz_brand_kb k on k.brand_id=b.id and k.org_id=b.org_id where f.id::text=$1 and f.org_id=$2`,[factoryId,orgId]);
 if(!i)throw Error('Завод недоступен');return compose(orgId,i);
}
