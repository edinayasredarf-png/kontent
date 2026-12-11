import { one,q,tx } from "./db";
export interface ChannelRow {id:string;kind:string;title:string;brand_id:string;brand:string;signature:string;factory_names:string[];status:string}
export async function factoryChannelRows(orgId:string,factoryId?:string):Promise<ChannelRow[]> {
  return q<ChannelRow>(`select c.id,c.kind,c.title,c.brand_id,c.signature,c.status,b.name brand,
    array(select f.name from kz_factories f where f.org_id=c.org_id and f.brand_id=c.brand_id and c.id=any(f.channel_ids) order by f.name) factory_names
    from kz_channels c join kz_brands b on b.id=c.brand_id and b.org_id=c.org_id
    where c.org_id=$1 and c.status='active' ${factoryId?"and exists(select 1 from kz_factories f where f.id=$2 and f.org_id=$1 and f.brand_id=c.brand_id and c.id=any(f.channel_ids))":""} order by b.name,c.created_at`,factoryId?[orgId,factoryId]:[orgId]);
}
export async function selectFactoryChannels(orgId:string,factoryId:string,ids:string[]) {
  if(ids.some(id=>!/^[a-f0-9-]{36}$/i.test(id)))throw new Error("Некорректный канал");
  return tx(async run=>{
    const [f]=await run<{brand_id:string;channel_ids:string[]}>("select brand_id,channel_ids from kz_factories where id=$1 and org_id=$2 for update",[factoryId,orgId]);
    if(!f)throw new Error("Завод недоступен");
    const valid=await run<{id:string}>("select id from kz_channels where org_id=$1 and brand_id=$2 and status='active' and id=any($3::uuid[])",[orgId,f.brand_id,[...new Set(ids)]]);
    if(valid.length!==new Set(ids).size)throw new Error("Можно выбрать только каналы бренда этого завода");
    await run("update kz_factories set channel_ids=$3 where id=$1 and org_id=$2",[factoryId,orgId,valid.map(c=>c.id)]);
    await run("update kz_publications p set status='failed',error='Канал отключён от завода',updated_at=now() from kz_content_items i where p.item_id=i.id and i.factory_id=$1 and p.org_id=$2 and p.status='queued' and not(p.channel_id=any($3::uuid[]))",[factoryId,orgId,valid.map(c=>c.id)]);
  });
}
