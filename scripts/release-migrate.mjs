/** Additive release migration before the candidate starts listening. No production calls at build time. */
import fs from 'node:fs/promises';
import {connect} from './pg.mjs';
export async function migrateRelease(c,read=fs.readFile){
 await c.query('begin');
 try{
  await c.query("set local lock_timeout='10s'");await c.query("set local statement_timeout='60s'");
  await c.query('select pg_advisory_xact_lock(727004)');
  for(const name of ['043_delivery_safety.sql','044_editorial.sql']){
  const exists=await c.query('select 1 from kz_migrations where name=$1',[name]);
  if(!exists.rowCount){await c.query(await read(new URL('../db/'+name,import.meta.url),'utf8'));await c.query('insert into kz_migrations(name) values($1)',[name]);}
  }
  await c.query('commit');
 }catch(e){await c.query('rollback');throw e;}
}
if(process.argv[1]&&new URL(import.meta.url).pathname===process.argv[1]){
 // CI boots the image without credentials; normal health remains 503 in that case.
 if(process.env.DATABASE_URL||process.env.TIMEWEB_DATABASE_URL){
  let c;try{c=await connect();await migrateRelease(c);console.log('Release schema ready');}
  catch{console.error('Release migration failed; candidate will not start');process.exitCode=1;}
  finally{if(c)await c.end();}
 }
}
