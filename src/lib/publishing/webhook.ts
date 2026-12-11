import { createHmac } from "node:crypto";
import { PublishError, UncertainDelivery, type Provider } from "./types";
import { safeRequest } from "../safefetch";
import { media } from "./http";
async function send(c: Record<string,string>, payload: unknown, final=false) {
  if (!c.target) throw new PublishError("Укажите адрес webhook");
  const body=JSON.stringify(payload),ts=String(Math.floor(Date.now()/1000));
  let response: {status:number;text:string};
  try { response=await safeRequest(c.target,{method:"POST",headers:{"Content-Type":"application/json","X-Timestamp":ts,...(c.token?{"X-Signature":`sha256=${createHmac('sha256',c.token).update(`${ts}.${body}`).digest('hex')}`}:{})},body,timeoutMs:30000}); }
  catch { if(final)throw new UncertainDelivery();throw new PublishError("Webhook временно недоступен",true); }
  if(final&&response.status>=500)throw new UncertainDelivery();
  if(response.status>=300)throw new PublishError(`Webhook ответил HTTP ${response.status}`,response.status===429||!final&&response.status>=500);
  let j: Record<string,unknown>={};try{j=JSON.parse(response.text)}catch{if(final)throw new UncertainDelivery("Webhook не вернул подтверждение публикации. Проверьте внешний сценарий.")}
  return j;
}
export const webhook:Provider={kind:"webhook",async verify(c){await send(c,{event:"ping"});return new URL(c.target).hostname},async publish(input,c){
  const images=media(input),urls=input.imageUrls?.length?input.imageUrls:input.imageUrl?[input.imageUrl]:[];
  const total=images.reduce((s,i)=>s+i.data.length,0);
  if(total>=6_000_000&&urls.length!==images.length)throw new PublishError("Изображения больше 6 МБ. Настройте публичные ссылки APP_URL или уменьшите размер материала.");
  const files=images.map((i,n)=>({mime:i.mime,...(total<6_000_000?{base64:i.data.toString('base64')}:{}),url:urls[n],order:n}));
  const a=input.article;
  const j=await send(c,{event:a?"article.publish":"post.publish",publication_id:input.publicationId,text:input.text,...a,image:files[0]??null,images:files},true);
  if(!j||!['string','number'].includes(typeof j.id)||!String(j.id)||typeof j.url!=="string"||!/^https:\/\//.test(j.url)||j.status!=="published"||j.publication_id!==input.publicationId)throw new UncertainDelivery("Внешний сценарий не подтвердил выпуск: нужны id, HTTPS url, status=published и исходный publication_id. Проверьте сценарий перед повтором.");
  return {externalId:String(j.id),url:j.url};
}};
