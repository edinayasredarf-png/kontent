"use server";
import {requireWriter} from './auth';import{q}from'./db';import{revalidatePath}from'next/cache';
export async function approveMaterialQuality(f:FormData){const c=await requireWriter();await q("update kz_content_items set meta=meta||jsonb_build_object('qualityApprovedBody',body) where id=$1 and org_id=$2",[String(f.get('item')),c.org.id]);revalidatePath('/app','layout');}
