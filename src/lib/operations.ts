import{one,q}from'./db';import{open}from'./crypto';import{notify,notifyPlatformAdmins}from'./notify';
export async function operationState(){
 const queue=await one<{queued:number;unknown:number;failed:number;oldest:string|null}>(`select count(*) filter(where status='queued')::int queued,count(*) filter(where status='unknown')::int unknown,count(*) filter(where status='failed' and updated_at>now()-interval '1 hour')::int failed,min(next_attempt_at) filter(where status='queued')::text oldest from kz_publications`);
 const tick=await one<{updated_at:string}>("select updated_at::text from kz_kv where key='last_tick'");
 const backup=await one<{value:{at?:string;restored?:boolean;size?:number;offsite?:boolean}}>("select value from kz_kv where key='last_backup'");
 const warnings:string[]=[];
 if(!tick||Date.now()-Date.parse(tick.updated_at)>900000)warnings.push('Основной воркер не сообщал об успешном проходе более 15 минут');
 if(queue?.oldest&&Date.now()-Date.parse(queue.oldest)>600000)warnings.push('В очереди есть публикации с задержкой более 10 минут');
 if(queue?.unknown)warnings.push(`Отправок без подтверждения: ${queue.unknown}. Нужна проверка каналов`);
 if((queue?.failed||0)>4)warnings.push(`Ошибок публикации за час: ${queue!.failed}`);
 if(!backup?.value?.at||Date.now()-Date.parse(backup.value.at)>93600000||!backup.value.restored)warnings.push('Нет свежей резервной копии с подтверждённым восстановлением');
 if(backup?.value?.restored&&!backup.value.offsite)warnings.push('Автоматическая внешняя копия не настроена. Подключите S3-хранилище для защиты от потери сервера');
 return{queue,tick:tick?.updated_at||null,backup:backup?.value||null,warnings};
}
export async function checkOperations(){const state=await operationState(),hour=new Date().toISOString().slice(0,13),day=hour.slice(0,10);
 for(const message of state.warnings)await notifyPlatformAdmins({kind:'report',title:'Требуется проверка сервиса',body:message,href:'/app/admin/operations',dedupe:`ops:${message.replace(/\d+/g,'n')}:${hour}`});
 const channels=await q<{id:string;org_id:string;title:string;credentials:unknown}>("select id,org_id,title,credentials from kz_channels where status='active' order by created_at limit 1000");
 for(const ch of channels){try{const c=open(ch.credentials),expires=Number(c.expiresAt);if(c.oauth&&expires>0&&expires<Date.now()+7*86400000)await notify(ch.org_id,{kind:'setup',title:`Проверьте доступ: ${ch.title}`,body:'Срок доступа скоро истекает. Если автоматическое обновление не сработает, переподключите канал.',href:'/app/channels',to:'managers',dedupe:`access:${ch.id}:${day}`})}catch{await notify(ch.org_id,{kind:'setup',title:'Не удалось прочитать доступ канала',body:ch.title,href:'/app/channels',to:'managers',dedupe:`access-broken:${ch.id}:${day}`})}}
 const storage=await q<{org_id:string;bytes:string}>("select org_id,sum(size)::text bytes from kz_assets group by org_id having sum(size)>135000000");
 for(const row of storage)await notify(row.org_id,{kind:'setup',title:'Хранилище почти заполнено',body:'Удалите ненужные изображения или обратитесь в поддержку перед массовой генерацией.',href:'/app/settings',to:'managers',dedupe:`storage:${day}`});
 return{warnings:state.warnings.length};}
