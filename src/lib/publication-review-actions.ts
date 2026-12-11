"use server";
import { requireWriter } from "./auth";
import { reviewPublication,resolveDelivery } from "./publication-review";
import { revalidatePath } from "next/cache";
import { audit } from "./admin";
export async function reviewPublicationAction(itemId:string){const c=await requireWriter();try{return{ok:true as const,channels:await reviewPublication(c.org.id,itemId)}}catch(e){return{ok:false as const,error:(e as Error).message}}}
export async function resolveDeliveryAction(_:unknown,f:FormData){const c=await requireWriter();try{const id=String(f.get('publication')),published=f.get('result')==='published';const item=await resolveDelivery(c.org.id,id,published,String(f.get('url')||''),f.get('confirmed')==='on');await audit(c.user,'delivery_resolved','publication',id,{published});const {settleItem}=await import('./pipeline');await settleItem(item);revalidatePath('/app','layout');return{ok:published?'Публикация подтверждена':'Разрешена одна повторная попытка отправки'}}catch(e){return{error:(e as Error).message}}}
