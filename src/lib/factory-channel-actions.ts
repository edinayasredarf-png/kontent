"use server";
import { revalidatePath } from "next/cache";
import { requireWriter } from "./auth";
import { selectFactoryChannels } from "./factory-channels";
export async function saveFactoryChannelSelection(_:unknown,f:FormData){
  const c=await requireWriter();
  try{await selectFactoryChannels(c.org.id,String(f.get('factory')),f.getAll('channels').map(String));revalidatePath('/app','layout');return{ok:'Каналы завода сохранены'}}catch(e){return{error:(e as Error).message}}
}
