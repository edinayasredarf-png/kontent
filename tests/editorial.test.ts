import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {kbBlock} from '../src/lib/kb/use';
import {cleanProfile,cleanStyle,styleIsEmpty} from '../src/lib/kb/types';
import {styleFromForm,styleToForm} from '../src/lib/kb/edit';
import {contextPassages,snapshotSource,sourcePrompt} from '../src/lib/source-context';
import {compatibleDraft,reviewDraft} from '../src/lib/editorial/review';
import {materialEditorial,materialHash} from '../src/lib/editorial/context';
import {recordEditorial,feedbackEditorial} from '../src/lib/editorial/store';
import {newEditorialScope,withEditorial,editorialScope} from '../src/lib/editorial/runtime';
import {materialQuality} from '../src/lib/content-quality';

test('large company profile cannot truncate the voice, and style-only fields survive form roundtrip',()=>{
 const profile=cleanProfile({about:'Факт '.repeat(300),products:Array.from({length:20},(_,n)=>({name:'Продукт '+n,desc:'Описание '.repeat(40)})),proof:Array.from({length:25},()=> 'Доказательство '.repeat(20))});
 const style=cleanStyle({author:'Основатель',purpose:'Объяснять',badSamples:['Уникальное решение — штамп'],person:'Вы',samples:['КОНТРОЛЬНЫЙ_ГОЛОС'],dislike:['делимся лайфхаками']});
 const text=kbBlock(profile,style);assert.ok(text.length>4200);assert.match(text,/КОНТРОЛЬНЫЙ_ГОЛОС/);assert.match(text,/Основатель/);assert.match(text,/штамп/);assert.equal(styleIsEmpty(cleanStyle({samples:['Только образец']})),false);
 const form=styleToForm(style);assert.deepEqual(styleFromForm(k=>form[k as keyof typeof form]),style);
});
test('long-source selection finds middle facts and preserves all source snapshots',()=>{
 const text='Начало '.repeat(1000)+'ФАКТ_В_СЕРЕДИНЕ: инвентаризация, стоимость 543 рубля. '+'Конец '.repeat(1000);
 assert.match(contextPassages(text,1800,'инвентаризация'),/ФАКТ_В_СЕРЕДИНЕ/);
 assert.ok(contextPassages(text,1000,'инвентаризация').length>100);
 const source=snapshotSource([{title:'Один',url:'https://example.org',body:text,media:[],status:'full'},{title:'Два',url:'https://example.net',body:'ВТОРОЙ_ИСТОЧНИК',media:[],status:'full'}]);
 assert.match(sourcePrompt(source,7000,'инвентаризация'),/ВТОРОЙ_ИСТОЧНИК/);assert.equal(source.documents![0].body,text);
});
test('editor checks, performs one bounded repair and verifies the repaired result',async()=>{
 const answers=[JSON.stringify({issues:[{category:'style',severity:'error',message:'Убрать штамп'}]}),'Простой конкретный текст',JSON.stringify({issues:[]})];let calls=0;
 const out=await reviewDraft(async()=>answers[calls++],'Уникальное решение','Пиши текст','Объясни пользу','Голос: спокойно');
 assert.equal(out.text,'Простой конкретный текст');assert.equal(out.report.status,'repaired');assert.equal(out.report.repairs,1);assert.equal(calls,3);
 const failed=await reviewDraft(async()=>{throw Error('network')},'Черновик','Пиши','Задача','Контекст');assert.equal(failed.text,'Черновик');assert.equal(failed.report.status,'unavailable');
});
test('editor cannot silently lose slides, change numeric schema fields or remove image/link attributes',()=>{
 assert.equal(compatibleDraft('{"slides":[{"body":"A"},{"body":"B"}],"n":2}','{"slides":[{"body":"C"}],"n":1}'),false);
 assert.equal(compatibleDraft('<p>A</p><img src="/a"><a href="/b">B</a>','<p>C</p><img src="/x"><a href="/b">D</a>'),false);
 assert.equal(compatibleDraft('{"slides":[{"body":"A"}],"n":1}','{"slides":[{"body":"C"}],"n":1}'),true);
});
test('concurrent editorial scopes never exchange brand context',async()=>{
 const run=(brand:string)=>withEditorial(newEditorialScope(brand,'edit'),async()=>{await new Promise(r=>setTimeout(r,5));return editorialScope()?.context});
 assert.deepEqual(await Promise.all([run('Brand A'),run('Brand B')]),['Brand A','Brand B']);assert.equal(editorialScope(),undefined);
});
test('tenant-scoped context, confirmed brand facts, saved feedback and semantic approval invalidation',async()=>{
 const db=await PGlite.create(),g=globalThis as typeof globalThis&{_pool?:unknown},old=g._pool;
 try{
  await db.exec(await readFile(new URL('../db/adminer-schema.sql',import.meta.url),'utf8'));
  g._pool={query:db.query.bind(db),connect:async()=>({query:db.query.bind(db),release(){}})};
  const sql=async<T=Record<string,unknown>>(s:string,p:unknown[]=[])=> (await db.query(s,p)).rows as T[];
  const [org]=await sql<{id:string}>("insert into kz_orgs(name) values('Org') returning id"),[other]=await sql<{id:string}>("insert into kz_orgs(name) values('Other') returning id");
  const [a]=await sql<{id:string}>("insert into kz_brands(org_id,name) values($1,'Brand A') returning id",[org.id]),[b]=await sql<{id:string}>("insert into kz_brands(org_id,name) values($1,'Brand B') returning id",[org.id]);
  await sql("insert into kz_brand_kb(org_id,brand_id,profile,style) values($1,$2,$3::jsonb,$4::jsonb)",[org.id,a.id,JSON.stringify({proof:['Цена 543 рубля']}),JSON.stringify({voice:'ГОЛОС_А',person:'Вы'})]);
  const [f]=await sql<{id:string}>("insert into kz_factories(org_id,brand_id,name,brief) values($1,$2,'Factory',$3::jsonb) returning id",[org.id,a.id,JSON.stringify({emoji:'none',examples:'ПРИМЕР_ЗАВОДА'})]);
  const meta={source:{title:'Документ',body:'ФАКТ_ИСТОЧНИКА',url:''},requirements:'ТРЕБОВАНИЕ_АВТОРА',carousel:{slides:[{title:'A',body:'B'}]}};
  const [i]=await sql<{id:string}>("insert into kz_content_items(org_id,brand_id,factory_id,topic,body,meta,status) values($1,$2,$3,'Topic','Стоимость 543 рубля',$4::jsonb,'ready') returning id",[org.id,a.id,f.id,JSON.stringify(meta)]);
  await sql("insert into kz_editorial_examples(org_id,brand_id,body,body_hash) values($1,$2,'ЧУЖОЙ_СТИЛЬ','foreign')",[org.id,b.id]);
  await sql("update kz_brand_kb set style_manual='{\"voice\":\"ГОЛОС_А_РУЧНОЙ\"}'::jsonb where brand_id=$1",[a.id]);
  await sql("update kz_brand_kb set style='{\"voice\":\"НОВЫЙ_АВТОСТИЛЬ\"}'::jsonb where brand_id=$1",[a.id]);
  const loaded=await materialEditorial(org.id,i.id);assert.match(loaded.context,/ГОЛОС_А_РУЧНОЙ/);assert.equal(loaded.context.includes('НОВЫЙ_АВТОСТИЛЬ'),false);for(const text of ['ГОЛОС_А','ПРИМЕР_ЗАВОДА','ФАКТ_ИСТОЧНИКА','ТРЕБОВАНИЕ_АВТОРА'])assert.ok(loaded.context.includes(text));assert.equal(loaded.context.includes('ЧУЖОЙ_СТИЛЬ'),false);await assert.rejects(()=>materialEditorial(other.id,i.id));
  const scope=newEditorialScope(loaded.context,'create',{orgId:org.id,itemId:i.id});scope.reports.push({status:'needs_review',checks:1,repairs:0,issues:[{category:'style',severity:'error',message:'Проверить обращение'}]});
  await recordEditorial(scope,a.id,'',loaded.item.body,0);let quality=await materialQuality(org.id,i.id);assert.deepEqual(quality.unverified,[]);assert.equal(quality.requiresReview,true);
  await assert.rejects(()=>feedbackEditorial(other.id,i.id,'example'));await feedbackEditorial(org.id,i.id,'example');quality=await materialQuality(org.id,i.id);assert.equal(quality.approved,true);assert.equal(quality.requiresReview,false);
  await sql("update kz_content_items set meta=meta||'{\"editorialPending\":true}'::jsonb where id=$1",[i.id]);assert.equal((await materialQuality(org.id,i.id)).requiresReview,true);await assert.rejects(()=>feedbackEditorial(org.id,i.id,'accepted'));await sql("update kz_content_items set meta=meta-'editorialPending' where id=$1",[i.id]);
  assert.equal((await sql("select feedback from kz_editorial_runs where item_id=$1",[i.id]))[0].feedback,'accepted');
  assert.match((await materialEditorial(org.id,i.id)).context,/ОДОБРЕННЫЕ ПРИМЕРЫ/);
  await sql("update kz_content_items set meta=jsonb_set(meta,'{carousel,slides,0,body}','\"Changed\"'::jsonb) where id=$1",[i.id]);
  assert.equal((await materialQuality(org.id,i.id)).approved,false);
  scope.outputMeta=loaded.item.meta;await assert.rejects(()=>recordEditorial(scope,a.id,'',loaded.item.body,0),/Контекст материала изменился/);
  assert.notEqual(materialHash('Same',{poll:{question:'A'}}),materialHash('Same',{poll:{question:'B'}}));
 }finally{g._pool=old;await db.close()}
});

test('actual generation and AI edits carry brand/source context, record checks and refund rejected edits',async()=>{
 const {buildItem}=await import('../src/lib/pipeline'),{aiEditText}=await import('../src/lib/text-tools'),{withUsage}=await import('../src/lib/billing');
 const db=await PGlite.create(),g=globalThis as typeof globalThis&{_pool?:unknown},old=g._pool,previousFetch=globalThis.fetch,env={url:process.env.SELFHOSTED_LLM_URL,model:process.env.SELFHOSTED_LLM_MODEL};
 try{
  await db.exec(await readFile(new URL('../db/adminer-schema.sql',import.meta.url),'utf8'));
  let tail=Promise.resolve();const connect=async()=>{const previous=tail;let release!:()=>void;tail=new Promise<void>(r=>release=r);await previous;return{query:(s:string,p:unknown[]=[])=>db.query(s,p),release}};
  g._pool={connect,async query(s:string,p:unknown[]=[]){const c=await connect();try{return await c.query(s,p)}finally{c.release()}}};
  const sql=async<T=Record<string,unknown>>(s:string,p:unknown[]=[])=> (await db.query(s,p)).rows as T[];
  const [org]=await sql<{id:string}>("insert into kz_orgs(name,balance_kop,token_value_kop) values('Integration',10000,10000) returning id");
  const [brand]=await sql<{id:string}>("insert into kz_brands(org_id,name,tone) values($1,'Integration brand','СПОКОЙНЫЙ_ГОЛОС') returning id",[org.id]);
  const [factory]=await sql<{id:string}>("insert into kz_factories(org_id,brand_id,name,brief) values($1,$2,'Factory','{\"images\":false}') returning id",[org.id,brand.id]);
  const [item]=await sql<{id:string}>("insert into kz_content_items(org_id,brand_id,factory_id,topic,meta,status) values($1,$2,$3,'Topic',$4::jsonb,'idea') returning id",[org.id,brand.id,factory.id,JSON.stringify({textModel:'chosen-editor',source:{title:'Article',url:'',body:'ПОЛНЫЙ_ИСТОЧНИК: семейные документы сохраняют воспоминания.'}})]);
  process.env.SELFHOSTED_LLM_URL='https://gateway.example/v1';process.env.SELFHOSTED_LLM_MODEL='test-editor';
  const models:string[]=[];let reject=false;const calls:{system:string;user:string}[]=[];
  globalThis.fetch=async(_url,init)=>{const body=JSON.parse(String(init?.body)),system=body.messages[0].content,user=body.messages[1].content;models.push(body.model);calls.push({system,user});const reviewer=system.startsWith('Ты проверяющий редактор.');const answer=reviewer?(reject?'invalid review JSON':JSON.stringify({issues:[]})):system.startsWith('Ты корректор.')?(user.match(/Текст:\n<<<\n([\s\S]*?)\n>>>/)?.[1]||''):user.includes('Команда: Сократи текст')?'Сохраняйте семейные документы: они помогают передавать воспоминания.':'Семейные документы помогают сохранять воспоминания. Соберите письма и фотографии в одном месте, чтобы возвращаться к важным историям вместе с близкими.';return new Response(JSON.stringify({choices:[{message:{content:answer}}]}));};
  const generated=await withUsage({orgId:org.id},()=>buildItem(org.id,item.id));assert.equal(generated.ok,true);
  const [saved]=await sql<{body:string;meta:{editorial:{status:string}}}>('select body,meta from kz_content_items where id=$1',[item.id]);assert.equal(saved.meta.editorial.status,'passed');assert.ok(models.every(m=>m==='chosen-editor'));assert.ok(calls.some(c=>c.user.includes('ПОЛНЫЙ_ИСТОЧНИК')&&c.user.includes('СПОКОЙНЫЙ_ГОЛОС')));
  const balance=Number((await sql<{balance_kop:string}>('select balance_kop from kz_orgs where id=$1',[org.id]))[0].balance_kop);
  const changed=await withUsage({orgId:org.id},()=>aiEditText(org.id,saved.body,'shorten','',undefined,item.id,'НЕСОХРАНЁННОЕ_ПИСЬМО: соседний блок'));assert.equal(changed.ok,true,JSON.stringify(changed));assert.ok(models.every(m=>m==='chosen-editor'));assert.ok(calls.some(c=>c.user.includes('НЕСОХРАНЁННОЕ_ПИСЬМО')&&c.user.includes('ПОЛНЫЙ_ИСТОЧНИК')&&c.user.includes('СПОКОЙНЫЙ_ГОЛОС')));
  const afterPaid=Number((await sql<{balance_kop:string}>('select balance_kop from kz_orgs where id=$1',[org.id]))[0].balance_kop);assert.equal(balance-afterPaid,50);
  reject=true;const failed=await withUsage({orgId:org.id},()=>aiEditText(org.id,saved.body,'shorten','',undefined,item.id));assert.equal(failed.ok,false);
  assert.equal(Number((await sql<{balance_kop:string}>('select balance_kop from kz_orgs where id=$1',[org.id]))[0].balance_kop),afterPaid);
  assert.equal((await sql<{body:string}>('select body from kz_content_items where id=$1',[item.id]))[0].body,saved.body);
  assert.equal((await sql('select * from kz_editorial_runs where org_id=$1',[org.id])).length,3);
  reject=false;const beforeLong=calls.filter(c=>c.system.startsWith('Ты проверяющий редактор.')).length;
  const long=await withUsage({orgId:org.id},()=>aiEditText(org.id,(saved.body+'\n\n').repeat(180),'fix'));assert.equal(long.ok,true,JSON.stringify(long));assert.equal(calls.filter(c=>c.system.startsWith('Ты проверяющий редактор.')).length-beforeLong,1);
 }finally{g._pool=old;globalThis.fetch=previousFetch;if(env.url===undefined)delete process.env.SELFHOSTED_LLM_URL;else process.env.SELFHOSTED_LLM_URL=env.url;if(env.model===undefined)delete process.env.SELFHOSTED_LLM_MODEL;else process.env.SELFHOSTED_LLM_MODEL=env.model;await db.close()}
});

test('same-length edits to source samples invalidate the learned-style cache',async()=>{
 const {styleDocumentsHash}=await import('../src/lib/kb/analyze');
 assert.notEqual(styleDocumentsHash([{id:'one',text:'Стиль А'}]),styleDocumentsHash([{id:'one',text:'Стиль Б'}]));
});
test('AI rewriting cannot retain tag counts while replacing image or link targets',async()=>{
 const {runEdit}=await import('../src/lib/text-tools');
 const before='<p>Исходный текст для проверки.</p><img src="/own-image"><a href="https://own.example/">Подробнее</a>';
 const r=await runEdit(async()=>before.replace('/own-image','/foreign-image'),' '+before,'polish');assert.equal(r.ok,false);
});

test('source dates, notes and full editorial instructions survive serialization',async()=>{
 const {cleanMaterialSource}=await import('../src/lib/source-context');
 const instructions='Начало. '+'Подробное задание '.repeat(400)+'КОНЕЦ_ЗАДАНИЯ';
 const source=snapshotSource([{title:'Новость',url:'https://example.org',body:'Факт',media:[],status:'full',date:'2026-12-11',note:'Подтверждение автора'}],instructions);
 const restored=cleanMaterialSource(JSON.parse(JSON.stringify(source)))!;
 assert.equal(restored.documents![0].date,'2026-12-11');assert.equal(restored.documents![0].note,'Подтверждение автора');assert.match(sourcePrompt(restored),/КОНЕЦ_ЗАДАНИЯ/);
});
