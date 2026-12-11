import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {charge,refund} from '../src/lib/wallet';
import {withUsage} from '../src/lib/billing';
import {recoverGenerations} from '../src/lib/generation-recovery';
import {factoryChannelRows,selectFactoryChannels} from '../src/lib/factory-channels';
import {resolveDelivery,reviewPublication} from '../src/lib/publication-review';
import {publishedAnalytics} from '../src/lib/published-analytics';
import {processQueue} from '../src/lib/pipeline';
import {seal} from '../src/lib/crypto';
import {checkPublication} from '../src/lib/publishing/preflight';
import {qualitySignals} from '../src/lib/content-quality';

test('publication preflight preserves media and checks actual platform constraints',()=>{
 const material={text:'Текст',kind:'carousel',images:3,availableImages:2};
 assert.ok(checkPublication(material,'vk').errors.length);
 assert.ok(checkPublication({...material,images:0,availableImages:0},'vk').errors.length);
 assert.ok(checkPublication({...material,images:11,availableImages:11},'max').errors.length);
 assert.ok(checkPublication({...material,text:'https://0.0.0.0:3000/register',availableImages:3},'vk').errors.length);
 assert.equal(checkPublication({...material,availableImages:3},'vk').errors.length,0);
 assert.ok(checkPublication({...material,text:'x'.repeat(501),availableImages:3},'threads').errors.length);
 assert.deepEqual(qualitySignals('Экономия 25%, стоимость 300 рублей','Бриф: экономия 25%'),['300 рублей']);
});

test('durable receipts, tenant channel isolation, unknown delivery and all-platform journal',async()=>{
 const db=await PGlite.create(),g=globalThis as typeof globalThis&{_pool?:unknown},previous=g._pool,oldFetch=globalThis.fetch;
 try{
  await db.exec(await readFile(new URL('../db/adminer-schema.sql',import.meta.url),'utf8'));
  let tail=Promise.resolve();const connect=async()=>{const prev=tail;let release!:()=>void;tail=new Promise<void>(r=>release=r);await prev;return{query:(s:string,p:unknown[]=[])=>db.query(s,p),release}};
  g._pool={connect,async query(s:string,p:unknown[]=[]){const c=await connect();try{return await c.query(s,p)}finally{c.release()}}};
  const sql=async<T=Record<string,unknown>>(s:string,p:unknown[]=[])=> (await db.query(s,p)).rows as T[];
  const [org]=await sql<{id:string}>("insert into kz_orgs(name,balance_kop,token_value_kop) values('Safety',10000,10000) returning id");
  const [other]=await sql<{id:string}>("insert into kz_orgs(name) values('Other') returning id");
  const [a]=await sql<{id:string}>("insert into kz_brands(org_id,name) values($1,'Same name') returning id",[org.id]);
  const [b]=await sql<{id:string}>("insert into kz_brands(org_id,name) values($1,'Same name') returning id",[org.id]);
  const [f]=await sql<{id:string}>("insert into kz_factories(org_id,brand_id,name,autopublish,approval) values($1,$2,'Factory',true,'auto') returning id",[org.id,a.id]);
  const [c]=await sql<{id:string}>("insert into kz_channels(org_id,brand_id,kind,title,credentials) values($1,$2,'telegram','Channel',$3::jsonb) returning id",[org.id,a.id,JSON.stringify(seal({token:'test',target:'@safety'}))]);
  const [foreign]=await sql<{id:string}>("insert into kz_channels(org_id,brand_id,kind,title) values($1,$2,'vk','Other brand') returning id",[org.id,b.id]);
  await assert.rejects(()=>selectFactoryChannels(org.id,f.id,[foreign.id]));
  await assert.rejects(()=>selectFactoryChannels(other.id,f.id,[c.id]));
  await selectFactoryChannels(org.id,f.id,[c.id]);
  assert.equal((await factoryChannelRows(org.id,f.id)).length,1);assert.equal((await factoryChannelRows(other.id,f.id)).length,0);
  assert.deepEqual((await sql('select autopublish,approval from kz_factories where id=$1',[f.id]))[0],{autopublish:true,approval:'auto'});
  const attempt=randomUUID(),[item]=await sql<{id:string}>("insert into kz_content_items(org_id,brand_id,factory_id,topic,status,meta) values($1,$2,$3,'Generation','generating',$4::jsonb) returning id",[org.id,a.id,f.id,JSON.stringify({generationAttempt:attempt})]);
  await withUsage({orgId:org.id},()=>charge(org.id,300,'Генерация: тест',item.id,undefined,{itemId:item.id,attempt}));
  const receipt=(await sql<{meta:{generationChargeId:string}}>('select meta from kz_content_items where id=$1',[item.id]))[0].meta.generationChargeId;assert.ok(receipt);
  await sql("update kz_content_items set updated_at=now()-interval '11 minutes',cost_kop=300 where id=$1",[item.id]);
  assert.equal(await recoverGenerations(),1);assert.equal(await recoverGenerations(),0);
  assert.equal(Number((await sql<{balance_kop:string}>('select balance_kop from kz_orgs where id=$1',[org.id]))[0].balance_kop),10000);
  await refund(org.id,300,'повтор',item.id,receipt);assert.equal(Number((await sql<{n:string}>('select count(*) n from kz_wallet_tx where refund_of=$1',[receipt]))[0].n),1);
  await assert.rejects(()=>withUsage({orgId:org.id},()=>charge(org.id,300,'Генерация: устарела',item.id,undefined,{itemId:item.id,attempt:randomUUID()})));
  assert.equal(Number((await sql<{balance_kop:string}>('select balance_kop from kz_orgs where id=$1',[org.id]))[0].balance_kop),10000);
  await sql("update kz_content_items set body='Text',status='scheduled' where id=$1",[item.id]);
  const [p]=await sql<{id:string}>("insert into kz_publications(org_id,item_id,channel_id,status,updated_at) values($1,$2,$3,'sending',now()-interval '11 minutes') returning id",[org.id,item.id,c.id]);
  let requests=0;globalThis.fetch=async()=>{requests++;return new Response(JSON.stringify({ok:true,result:{message_id:42}}))};
  await processQueue(1,item.id);assert.equal(requests,0);assert.equal((await sql('select status from kz_publications where id=$1',[p.id]))[0].status,'unknown');
  await assert.rejects(()=>resolveDelivery(other.id,p.id,false,'',true));await assert.rejects(()=>resolveDelivery(org.id,p.id,false,'',false));
  await resolveDelivery(org.id,p.id,false,'',true);
  await processQueue(1,item.id);assert.equal(requests,1);
  const sent=(await sql<{status:string;external_id:string}>('select status,external_id from kz_publications where id=$1',[p.id]))[0];assert.equal(sent.status,'published');assert.equal(sent.external_id,'42');
  await processQueue(1,item.id);assert.equal(requests,1);
  assert.equal((await reviewPublication(org.id,item.id))[0].errors.length,0);
  await sql("update kz_channels set kind='discord' where id=$1",[c.id]);
  const journal=await publishedAnalytics(org.id,{});assert.equal(journal.length,1);assert.equal(journal[0].kind,'discord');assert.equal(journal[0].last_fetched_at,null);
  // A timeout after a final request must never auto-retry.
  await sql("update kz_channels set kind='telegram' where id=$1",[c.id]);
  await sql("update kz_publications set status='queued' where id=$1",[p.id]);
  globalThis.fetch=async()=>{throw new Error('timeout')};await processQueue(1,item.id);
  assert.equal((await sql('select status from kz_publications where id=$1',[p.id]))[0].status,'unknown');
 }finally{globalThis.fetch=oldFetch;g._pool=previous;await db.close()}
});

test('Telegram does not retry a partially sent long post and rejects missing acknowledgement',async()=>{
 const {telegram}=await import('../src/lib/publishing/telegram');const previous=globalThis.fetch;let n=0;
 try{
  globalThis.fetch=async()=>{n++;return n===1?new Response(JSON.stringify({ok:true,result:{message_id:8}})):new Response(JSON.stringify({ok:false,error_code:429,description:'rate limited'}),{status:429})};
  await assert.rejects(()=>telegram.publish({text:'Текст '.repeat(1600)},{token:'test',target:'@safety'}),(e:unknown)=>!!(e as {uncertain:boolean}).uncertain);assert.equal(n,2);
  globalThis.fetch=async()=>new Response(JSON.stringify({ok:true,result:{}}));
  await assert.rejects(()=>telegram.publish({text:'Text'},{token:'test',target:'@safety'}),(e:unknown)=>!!(e as {uncertain:boolean}).uncertain);
 }finally{globalThis.fetch=previous}
});
