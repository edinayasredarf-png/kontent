import { Radio,Trash2 } from "lucide-react";
import { requireCtx } from "@/lib/auth";
import { can } from "@/lib/roles";
import { q } from "@/lib/db";
import { factoryChannelRows } from "@/lib/factory-channels";
import { CHANNEL_LABELS } from "@/lib/publishing/catalog";
import { botConfigured,botLink,botUsername } from "@/lib/max-bot";
import { saveFactoryChannelSelection } from "@/lib/factory-channel-actions";
import { deleteChannel,saveSignatureAction } from "@/lib/actions";
import { ChannelForm } from "./ChannelForm";
import { ChannelCheck } from "./ChannelCheck";
import { ModalButton } from "./ui/ModalButton";
import { Empty } from "./ui";
import { Form } from "./Form";
import { SubmitButton } from "./SubmitButton";
export async function ChannelsSection({factory}:{factory?:{id:string;brand_id:string;brand:string}}){
  const c=await requireCtx(),manage=can(c.org.role,'manage'),write=can(c.org.role,'write');
  const [rows,brands,available]=await Promise.all([factoryChannelRows(c.org.id,factory?.id),factory?Promise.resolve([{id:factory.brand_id,name:factory.brand}]):q<{id:string;name:string}>("select id,name from kz_brands where org_id=$1 order by name",[c.org.id]),factory&&write?q<{id:string;title:string;kind:string;selected:boolean}>(`select ch.id,ch.title,ch.kind,ch.id=any(f.channel_ids) selected from kz_channels ch join kz_factories f on f.brand_id=ch.brand_id and f.org_id=ch.org_id where f.id=$1 and f.org_id=$2 and ch.status='active' order by ch.created_at`,[factory.id,c.org.id]):Promise.resolve([])]);
  const groups=new Map<string,typeof rows>();for(const row of rows)groups.set(row.brand_id,[...(groups.get(row.brand_id)||[]),row]);
  return <section className="max-w-3xl space-y-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-semibold">Каналы</h1><p className="mt-2 text-sm text-ink2">{factory?'Только каналы, выбранные для публикации этого завода.':'Все каналы организации по брендам. На карточках указаны использующие их заводы.'}</p></div><div className="flex flex-wrap gap-2">{factory&&write&&<ModalButton className="btn btn-ghost" label="Выбрать каналы" title="Каналы завода"><Form action={saveFactoryChannelSelection} submit="Сохранить выбор"><input type="hidden" name="factory" value={factory.id}/>{available.map(ch=><label key={ch.id} className="flex items-center gap-3 rounded-xl bg-tile p-3"><input type="checkbox" name="channels" value={ch.id} defaultChecked={ch.selected}/><span>{CHANNEL_LABELS[ch.kind]} · {ch.title}</span></label>)}{!available.length&&<p className="text-sm text-ink2">У бренда пока нет подключённых каналов.</p>}</Form></ModalButton>}{manage&&<ModalButton className="btn btn-accent" label="Добавить канал" title="Подключить канал">{brands.length?<ChannelForm brands={brands} factoryId={factory?.id} ret={factory?`/app/factories/${factory.id}?tab=channels`:'/app/channels'} maxBot={botConfigured()?{link:botLink(),name:botUsername()}:undefined}/>:<p>Сначала создайте бренд.</p>}</ModalButton>}</div></div>
  {!rows.length&&<Empty icon={<Radio/>} title="Каналов пока нет" text={factory?'Выберите существующие каналы бренда или подключите новый канал.':'Подключите канал для своего бренда.'}/>}
  {[...groups].map(([brand,channels])=><section key={brand} className="space-y-3">{!factory&&<h2 className="text-lg font-semibold">{channels[0].brand}<span className="ml-2 text-sm text-ink3">{channels.length}</span></h2>}<div className="card divide-y divide-line">{channels.map(ch=><article key={ch.id} className="space-y-3 p-5"><div className="flex flex-wrap items-center gap-3"><span className="chip">{CHANNEL_LABELS[ch.kind]||ch.kind}</span><h3 className="min-w-0 flex-1 text-base font-medium">{ch.title}</h3><ChannelCheck id={ch.id} kind={ch.kind} brandId={ch.brand_id} manage={manage}/>{!factory&&manage&&<form action={deleteChannel}><input type="hidden" name="id" value={ch.id}/><SubmitButton data-confirm="Отключить канал во всех заводах? История публикаций сохранится." className="text-ink3 hover:text-bad" title="Отключить канал"><Trash2 size={16}/></SubmitButton></form>}</div>{!factory&&<p className="text-xs text-ink2">{ch.factory_names.length?`Заводы: ${ch.factory_names.join(', ')}`:'К заводам пока не привязан'}</p>}{write&&!['wordpress','webhook'].includes(ch.kind)&&<details><summary className="cursor-pointer text-xs text-ink2">Подпись канала</summary><form action={saveSignatureAction} className="mt-3 space-y-3"><input type="hidden" name="id" value={ch.id}/><textarea name="signature" defaultValue={ch.signature} maxLength={500} rows={2} className="input"/><SubmitButton className="btn btn-ghost">Сохранить подпись</SubmitButton></form></details>}</article>)}</div></section>)}
  </section>;
}
