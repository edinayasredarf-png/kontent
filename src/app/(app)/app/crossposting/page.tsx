import {pageCtx} from '@/lib/auth';
import {q} from '@/lib/db';
import {CrosspostingForm} from '@/components/CrosspostingForm';
import {DraftHost} from '@/components/DraftHost';
import {PRICES} from '@/lib/wallet';
import {tokens} from '@/lib/tokens';
export default async function Page({searchParams}:{searchParams:Promise<{draft?:string;err?:string;note?:string}>}){const c=await pageCtx('write'),sp=await searchParams;const factories=await q<{id:string;name:string;brand_id:string}>('select id,name,brand_id from kz_factories where org_id=$1 order by name',[c.org.id]);const channels=await q<{id:string;title:string;kind:string;brand_id:string}>("select id,title,kind,brand_id from kz_channels where org_id=$1 and status='active' and kind in ('vk','telegram','max') order by title",[c.org.id]);return <div className="space-y-6"><h1 className="text-3xl font-semibold">Кросспостинг</h1><p className="text-ink2">Ваш текст — в выбранные каналы.</p><CrosspostingForm factories={factories} channels={channels} price={c.org.unlimited?'':tokens(PRICES.edit)}/><DraftHost orgId={c.org.id} ids={(sp.draft||'').split(',').filter(x=>/^[a-f0-9-]{36}$/.test(x))} returnTo="/app/crossposting" free={c.org.unlimited} err={sp.err} note={sp.note}/></div>}
