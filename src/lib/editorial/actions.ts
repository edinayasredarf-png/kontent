"use server";
import {requireWriter} from '../auth';
import {q} from '../db';
import {revalidatePath} from 'next/cache';
import {feedbackEditorial} from './store';
export async function editorialFeedbackAction(f:FormData){const c=await requireWriter();const mode=String(f.get('mode'));if(!['accepted','rejected','example'].includes(mode))throw Error('Неизвестная оценка');await feedbackEditorial(c.org.id,String(f.get('item')),mode as 'accepted'|'rejected'|'example');revalidatePath('/app','layout');}
export async function removeEditorialExample(f:FormData){const c=await requireWriter();await q('delete from kz_editorial_examples where id::text=$1 and org_id=$2',[String(f.get('id')),c.org.id]);revalidatePath('/app','layout');}
