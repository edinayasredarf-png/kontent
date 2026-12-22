import { PRICES } from "@/lib/wallet";
import {tokens} from "@/lib/tokens";
import { notFound } from "next/navigation";
import { pageCtx } from "@/lib/auth";
import { one,q } from "@/lib/db";
import { cleanKit } from "@/lib/images";
import { seedDesign } from "@/lib/email/design";
import type { EmailMeta } from "@/lib/docs";
import { EmailBuilder } from "@/components/email/EmailBuilder";
export default async function EmailPage({params}:{params:Promise<{id:string}>}){
 const c=await pageCtx("write");const {id}=await params;
 const it=await one<{id:string;factory_id:string;brand_id:string;brand:string;kit:unknown;body:string;meta:{email?:EmailMeta};version:string}>("select i.id,i.factory_id,i.brand_id,i.body,i.meta,i.updated_at::text version,b.name brand,b.kit from kz_content_items i join kz_brands b on b.id=i.brand_id and b.org_id=i.org_id where i.id::text=$1 and i.org_id=$2 and i.kind='email'",[id,c.org.id]);if(!it)notFound();
 const m=it.meta.email??{subject:"",preheader:"",headline:"",cta:"",ctaUrl:""};const design=m.design?.sourceBody===it.body?m.design:seedDesign(it.body,m,cleanKit(it.kit).colors?.[0]?.hex);
 const assets=await q<{id:string;name:string}>("select id,name from kz_assets where org_id=$1 and brand_id=$2 order by created_at desc limit 60",[c.org.id,it.brand_id]);
 return <EmailBuilder itemId={id} factoryId={it.factory_id} brand={it.brand} initial={design} initialSubject={m.subject} initialPreheader={m.preheader} initialVersion={it.version} assets={assets} editPrice={c.org.unlimited?"без списания":tokens(PRICES.edit)}/>;
}
