import test from 'node:test';import assert from 'node:assert/strict';
test('release migration serializes candidates, records exactly once and rolls back on failure',async()=>{
 const {migrateRelease}=await import(new URL('../scripts/release-migrate.mjs',import.meta.url).href);
 const calls:string[]=[];const applied=new Set<string>();let fail=false,readCount=0;
 const c={async query(sql:string,params:string[]=[]){calls.push(sql);if(sql.startsWith('select 1'))return{rowCount:applied.has(params[0])?1:0};if(sql.startsWith('insert into'))applied.add(params[0]);return{rowCount:1}}};
 await migrateRelease(c,async()=>{readCount++;return'-- test migration'});assert.ok(calls.includes('select pg_advisory_xact_lock(727004)'));assert.equal(calls.at(-1),'commit');
 await migrateRelease(c,async()=>{readCount++;return''});assert.equal(readCount,2);
 applied.clear();await assert.rejects(()=>migrateRelease(c,async()=>{throw Error('broken migration')}));assert.equal(calls.at(-1),'rollback');
});
