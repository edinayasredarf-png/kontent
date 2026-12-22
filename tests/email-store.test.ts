import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {storeEmailDesign} from "../src/lib/email/store";
import {seedDesign,block} from "../src/lib/email/design";
test("email save preserves source context, checks tenant/brand assets, statuses and concurrent edits",async()=>{
 const db=await PGlite.create();const global=globalThis as typeof globalThis & {_pool?:unknown};const old=global._pool;
 try{
 await db.exec(await readFile(new URL('../db/adminer-schema.sql',import.meta.url),'utf8'));global._pool={query:db.query.bind(db),connect:async()=>({query:db.query.bind(db),release(){}})};
 const {rows:[org]}=await db.query<{id:string}>("insert into kz_orgs(name) values('Email') returning id");const {rows:[other]}=await db.query<{id:string}>("insert into kz_orgs(name) values('Other') returning id");
 const {rows:[brand]}=await db.query<{id:string}>("insert into kz_brands(org_id,name) values($1,'Brand') returning id",[org.id]);const {rows:[brand2]}=await db.query<{id:string}>("insert into kz_brands(org_id,name) values($1,'Other brand') returning id",[org.id]);
 const {rows:[it]}=await db.query<{id:string;version:string}>("insert into kz_content_items(org_id,brand_id,kind,topic,body,status,meta) values($1,$2,'email','Topic','Old','ready',$3::jsonb) returning id,updated_at::text version",[org.id,brand.id,JSON.stringify({source:{title:'Source',body:'Full article'},email:{headline:'Heading'}})]);
 const design=seedDesign('<p>New text</p>',{});
 await assert.rejects(()=>storeEmailDesign(other.id,it.id,it.version,design,'Subject','Preview'));
 const result=await storeEmailDesign(org.id,it.id,it.version,design,'Subject','Preview');assert.ok(result.version);
 const {rows:[row]}=await db.query<{body:string;meta:any}>("select body,meta from kz_content_items where id=$1",[it.id]);assert.equal(row.meta.source.body,'Full article');assert.equal(row.meta.email.headline,'Heading');assert.equal(row.meta.email.design.sourceBody,row.body);
 await assert.rejects(()=>storeEmailDesign(org.id,it.id,it.version,design,'Overwrite',''),/другой вкладке/);
 const {rows:[asset]}=await db.query<{id:string}>("insert into kz_assets(org_id,brand_id,kind,name,mime,data,width,height,size) values($1,$2,'studio','Foreign','image/png',$3,10,10,4) returning id",[org.id,brand2.id,Buffer.from('data')]);design.rows[0].columns[0].push({...block('image'),url:`/api/assets/${asset.id}`});
 await assert.rejects(()=>storeEmailDesign(org.id,it.id,result.version,design,'Subject',''),/этому бренду/);
 // asset ownership is checked inside HTML blocks too
 design.rows[0].columns[0].pop();design.rows[0].columns[0][0].content=`<img src="/api/assets/${asset.id}">`;await assert.rejects(()=>storeEmailDesign(org.id,it.id,result.version,design,'Subject',''),/этому бренду/);
 for(const status of ['published','scheduled','generating']){await db.query('update kz_content_items set status=$2 where id=$1',[it.id,status]);await assert.rejects(()=>storeEmailDesign(org.id,it.id,result.version,seedDesign('<p>New</p>',{}),'Subject',''),/нельзя редактировать/);}
 await db.query("update kz_content_items set status='ready',meta=meta||'{\"editorialPending\":true}'::jsonb where id=$1",[it.id]);await assert.rejects(()=>storeEmailDesign(org.id,it.id,result.version,seedDesign('<p>New</p>',{}),'Subject',''),/нельзя редактировать/);
 }finally{global._pool=old;await db.close();}
});
