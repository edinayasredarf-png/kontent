import { MaterialQuality } from "./MaterialQuality";
import { PublicationPreflight } from "./PublicationPreflight";
import { Form } from "./Form";
import { resolveDeliveryAction } from "@/lib/publication-review-actions";
import { CHANNEL_LABELS } from "@/lib/publishing/catalog";
import {MaterialSourceContext} from "./MaterialSourceContext";
import Link from "next/link";
import { priceOf } from "@/lib/pipeline";
import { AlertTriangle, CalendarClock, ExternalLink, Send, Trash2 } from "lucide-react";
import { q } from "@/lib/db";
import { KIND, Status } from "@/components/ui";
import { AutoModal } from "@/components/AutoModal";
import { SubmitButton } from "@/components/SubmitButton";
import { MaterialImageFields } from "./MaterialImageFields";
import { imageModels } from "@/lib/creator/models";
import { cleanKit } from "@/lib/images";
import { IMAGE_KINDS } from "@/lib/item-images";
import { ImagePicker } from "./ImagePicker";
import { SlideEditor } from "./SlideEditor";
import { CarouselPanel } from "./CarouselPanel";
import { itemKindAction, itemDeleteAction, itemImageAction, itemGenerateAction, itemColorAction, itemEditAction, itemPublishAction, itemRescheduleAction } from "@/lib/item-modal-actions";

import { CALENDAR_COLORS, calendarColor, moscowToday } from "@/lib/calendar";
import { DraftBodyEditor } from "./DraftBodyEditor";
import { ArticleEditor } from "./ArticleEditor";
import { CarouselEditor } from "./CarouselEditor";
import { CAROUSEL_STYLES } from "@/lib/postsettings";
import { PRICES, tokens as rub } from "@/lib/wallet";
import type { SlideLayout } from "@/lib/carousel/layouts";
const NO_PUBLISH = ["reels", "email", "guide"], EDITABLE = ["idea", "approved", "ready", "failed", "rejected"];
const plain = (html: string) => html.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

const CH = CHANNEL_LABELS;
const PUB: Record<string, string> = { queued: "в очереди", sending: "отправляется", published: "опубликовано", failed: "ошибка", unknown: "Результат не подтверждён" };

/**
 * Материал редактируется в боковой панели календаря и публикаций, без перехода к старому плану завода.
 * returnTo — страница, на которой открыто окно (адрес без параметра item).
 */
export async function ItemModal({ orgId, id, returnTo, err, note, canWrite }: { orgId: string; id: string; returnTo: string; err?: string; note?: string; canWrite: boolean }) {
  const [it] = await q<{
    id: string; kind: string; topic: string; hook: string; body: string; status: string; image_id: string | null; factory_id: string | null; factory: string | null; brand: string;
    brief: unknown; kit: unknown; imageError: string | null; generationError: string | null; version: string; color: string | null; seo: {title?: string; description?: string; slug?: string} | null;
    carousel: { slides: {title: string; body: string; layout?: SlideLayout}[]; style?: string; photo?: boolean; design?: {color?: string; font?: string; format?: string} } | null;
    planned: string | null; pub_at: string | null; ptime: string | null; draft: boolean; slides: string[] | null; chans: string[] | null;
  }>(
    `select i.id,i.kind,i.topic,i.hook,i.body,i.status,i.image_id,i.factory_id,f.name factory,b.name brand,
            f.brief,b.kit,i.meta->>'imageError' "imageError",i.meta->>'generationError' "generationError",i.updated_at::text version,i.meta->>'calendarColor' color,i.meta->'seo' seo,i.meta->'carousel' carousel,
            to_char(i.planned_for,'YYYY-MM-DD') planned, i.meta->>'publishAt' pub_at,
            to_char((i.meta->>'publishAt')::timestamptz at time zone coalesce(f.schedule->>'tz','Europe/Moscow'),'HH24:MI') ptime,
            coalesce((i.meta->>'draft')::boolean,false) draft,
            (select array_agg(a.id order by a.position) from kz_assets a where a.item_id=i.id and a.position>=0) slides,
            (select array_agg(ch.title order by ch.created_at) from kz_channels ch where ch.id = any(f.channel_ids) and ch.org_id=i.org_id and ch.brand_id=i.brand_id) chans
       from kz_content_items i join kz_brands b on b.id=i.brand_id and b.org_id=i.org_id left join kz_factories f on f.id=i.factory_id and f.org_id=i.org_id where i.id=$1 and i.org_id=$2`, [id, orgId]);
  if (!it) return null;
  const pubs = await q<{ id:string; channel: string; kind: string; status: string; url: string | null; error: string | null; at: string | null }>(
    `select p.id,ch.title channel,ch.kind,p.status,p.external_url url,p.error,to_char(p.published_at,'DD.MM.YYYY HH24:MI') at from kz_publications p join kz_channels ch on ch.id=p.channel_id where p.item_id=$1 and p.org_id=$2 order by p.created_at`, [id, orgId]);
  const hid = (<><input type="hidden" name="id" value={it.id} /><input type="hidden" name="ret" value={returnTo} /></>);
  const dayLabel = (d: string | null) => (d ? new Date(d + "T12:00:00").toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" }) : "не задана");
  const text = ["seo", "email", "guide"].includes(it.kind) ? plain(it.body) : it.body;
  const editable = EDITABLE.includes(it.status);
  const canPublish = canWrite && ["ready", "failed"].includes(it.status) && !NO_PUBLISH.includes(it.kind) && !it.draft && it.factory_id;
  const canEditImage = canWrite && it.status === "ready" && IMAGE_KINDS.includes(it.kind);
  const models = canEditImage ? await imageModels() : [];
  const imageCost = IMAGE_KINDS.includes(it.kind) ? ` Если завод создаёт иллюстрации автоматически, картинка оплачивается отдельно (до ${rub(PRICES.image)}).` : "";
  const today = moscowToday();
  const openParams = new URLSearchParams({ item: id });
  const openHref = `${returnTo}${returnTo.includes("?") ? "&" : "?"}${openParams}`;
  const colorFields = <fieldset className="space-y-2"><legend className="mb-2 text-sm font-medium">Цвет материала</legend>
    <div className="flex flex-wrap gap-2">{[{ id: "", label: "Без метки", value: "var(--ink3)" }, ...CALENDAR_COLORS].map((color) => <label key={color.id} title={color.label} className="relative cursor-pointer">
      <input type="radio" name="color" value={color.id} defaultChecked={(calendarColor(it.color)?.id ?? "") === color.id} className="peer sr-only" />
      <span style={{ borderColor: color.value }} className="flex h-9 items-center gap-1.5 rounded-lg border px-2 text-xs text-ink2 transition peer-checked:bg-accent-soft peer-checked:ring-2 peer-checked:ring-accent peer-focus-visible:ring-2 peer-focus-visible:ring-accent"><span className="size-2 rounded-full" style={{ backgroundColor: color.value }} />{color.label}</span>
    </label>)}</div><p className="text-xs text-ink3">Метка помогает различать материалы в календаре и не меняет их статус.</p></fieldset>;

  return (
    <AutoModal key={it.id} title={KIND[it.kind] ?? it.kind} closeHref={returnTo}>
      <div className="space-y-4">
        {err && <p className="flex items-center gap-2 rounded-2xl bg-bad-soft px-4 py-3 text-sm text-bad"><AlertTriangle size={16} />{err}</p>}
        {it.status === "failed" && !err && it.generationError && <p role="alert" className="text-sm text-bad">{it.generationError}</p>}
        {note && <p className="rounded-2xl bg-accent-soft px-4 py-3 text-sm text-accent-ink">{note}</p>}
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2"><Status s={it.status} />{it.draft && <span className="chip">черновик</span>}</div>
          <h3 className="text-lg font-semibold leading-snug">{it.topic}</h3>
          {calendarColor(it.color) && <span className="chip"><span className="mr-1 inline-block size-2 rounded-full" style={{ backgroundColor: calendarColor(it.color)!.value }} />{calendarColor(it.color)!.label}</span>}
          <p className="text-sm text-ink2">{it.brand}{it.factory ? ` · ${it.factory}` : ""}</p>
        </div>

        {canWrite && <div className="flex flex-wrap gap-2">
          {!returnTo.startsWith("/app/create") && !returnTo.includes("tab=create") && <Link className="btn btn-ghost" href={returnTo.startsWith("/app/factories/") && it.factory_id ? `/app/factories/${it.factory_id}?tab=create&item=${it.id}` : `/app/create?item=${it.id}`}>Открыть в создании контента</Link>}
          {editable && it.factory_id && !it.carousel?.photo && <form action={itemGenerateAction}>{hid}<input type="hidden" name="version" value={it.version} />
            <SubmitButton className="btn btn-accent" data-confirm-ok={it.body ? "Создать заново" : "Создать"} data-confirm={it.body ? "Создать материал заново? Текущий текст будет заменён." + imageCost : undefined}>
              {it.body ? "Создать заново" : "Создать по идее"} · {rub(priceOf(it.kind, it.brief))}
            </SubmitButton>
          </form>}
          {editable && <form action={itemDeleteAction}>{hid}<SubmitButton className="btn btn-ghost text-bad" data-confirm="Удалить материал из контент-плана?" data-confirm-ok="Удалить"><Trash2 size={16} />Удалить</SubmitButton></form>}
        </div>}

        <div className="grid gap-3 rounded-2xl bg-tile p-4 text-sm sm:grid-cols-2">
          <div><span className="text-xs text-ink3">Дата выхода</span><p className="font-medium">{dayLabel(it.planned)}{it.ptime ? ` в ${it.ptime}` : ""}</p></div>
          <div><span className="text-xs text-ink3">Каналы публикации</span><p className="font-medium">{it.chans?.length ? it.chans.join(", ") : "не выбраны"}</p></div>
        </div>

        <MaterialSourceContext orgId={orgId} itemId={it.id} canEdit={canWrite}/>
        {it.hook && <p className="text-sm text-ink2"><b>Хук:</b> {it.hook}</p>}
        {it.slides?.length && !(canWrite && it.factory_id && it.carousel?.photo) ? (
          <div className="flex gap-2 overflow-x-auto">{it.slides.slice(0, 10).map((sid) => /* eslint-disable-next-line @next/next/no-img-element */ <img key={sid} src={`/api/assets/${sid}`} alt="" className="h-44 w-auto shrink-0 rounded-xl border border-line" />)}</div>
        ) : it.image_id ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/assets/${it.image_id}`} alt="Изображение к материалу" className="max-h-64 w-auto max-w-full rounded-xl border border-line" />
        ) : null}
        {canWrite && it.factory_id && it.carousel?.photo && it.slides?.length && <CarouselPanel itemId={it.id} factoryId={it.factory_id}
          meta={{ ...it.carousel, style: "brand" }} assets={it.slides.map(id => ({ id }))} editable={editable} free={false} ret={openHref} />}
        {canEditImage && <section className="space-y-4 rounded-2xl bg-tile p-4">
          <h4 className="font-semibold">Изображение материала</h4>
          {it.imageError && <p role="status" className="text-xs text-warn">{it.imageError}</p>}
          {it.image_id && <>
            <SlideEditor itemId={it.id} colors={(cleanKit(it.kit).colors ?? []).map(color => color.hex)} targets={[{ key: "image", label: "Править картинку", assetId: it.image_id }]} />
            <form action={itemImageAction} className="space-y-2">{hid}
              <input type="hidden" name="image_action" value="rework" />
              <input name="instruction" className="input" required maxLength={400} placeholder="Что изменить в картинке?" />
              <SubmitButton className="pill">Доработать ИИ · {rub(PRICES.image)}</SubmitButton>
            </form>
            <form action={itemImageAction}>{hid}
              <input type="hidden" name="image_action" value="remove" />
              <SubmitButton className="pill !text-bad" data-confirm="Удалить изображение из материала?">Удалить картинку</SubmitButton>
            </form>
          </>}
          <form action={itemImageAction} className="space-y-2">{hid}
            <MaterialImageFields models={models} />
            <SubmitButton className="pill">{it.image_id ? "Создать заново" : "Создать картинку"} · {rub(PRICES.image)}</SubmitButton>
          </form>
          <form action={itemImageAction} className="space-y-2">{hid}
            <input type="hidden" name="image_action" value="attach" />
            <ImagePicker label="Прикрепить своё изображение" />
            <SubmitButton className="pill">Загрузить</SubmitButton>
          </form>
        </section>}
        {(!canWrite || !editable) && text && <div className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-2xl bg-tile p-4 text-sm leading-6">{text}</div>}

        <MaterialQuality orgId={orgId} id={id} editable={canWrite}/>{canWrite&&<PublicationPreflight id={id}/>}
        {canWrite&&pubs.filter(p=>p.status==="unknown").map(p=><div key={p.id} className="rounded-2xl bg-warn-soft p-4"><p className="mb-3 text-sm">Проверьте канал «{p.channel}»: пост мог уже выйти. Повторная отправка заблокирована до подтверждения.</p><Form action={resolveDeliveryAction} submit="Подтвердить результат"><input type="hidden" name="publication" value={p.id}/><select name="result" className="input"><option value="published">Пост вышел</option><option value="retry">Поста нет — отправить повторно</option></select><input name="url" type="url" className="input" placeholder="HTTPS-ссылка, если пост вышел"/><label className="flex gap-2 text-sm"><input type="checkbox" name="confirmed" required/>Я проверил канал и подтверждаю выбранный результат</label></Form></div>)}
        {pubs.length > 0 && (
          <div className="space-y-1.5 rounded-2xl bg-tile p-4 text-sm">
            <b>Публикации</b>
            {pubs.map((p, k) => (
              <p key={k} className="flex flex-wrap items-center gap-2 text-xs">
                <span className="chip !bg-surface">{CH[p.kind] ?? p.kind}: {p.channel}</span>
                <span className={p.status === "published" ? "text-good" : p.status === "failed" ? "text-bad" : "text-ink2"}>{PUB[p.status] ?? p.status}{p.at ? ` · ${p.at}` : ""}</span>
                {p.url && <a href={p.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-accent-ink">открыть<ExternalLink size={11} /></a>}
                {p.error && (p.status === "published" ? <span className="w-full rounded-xl bg-warn-soft px-3 py-2 text-warn">Опубликовано, но: {p.error}</span> : <span className="text-bad">{p.error.slice(0, 240)}</span>)}
              </p>
            ))}
          </div>
        )}

        {canWrite && it.status === "idea" && <form action={itemKindAction} className="my-5 flex flex-wrap items-end gap-3 rounded-2xl bg-tile p-4">{hid}<input type="hidden" name="version" value={it.version}/><label className="min-w-48 flex-1 space-y-2"><span className="label">Тип материала</span><select name="kind" defaultValue={it.kind} className="input">{Object.entries(KIND).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><SubmitButton className="btn btn-ghost">Сменить тип</SubmitButton><p className="w-full text-xs text-ink3">Тема, хук, дата и исходные материалы сохранятся.</p></form>}
        {canWrite && editable ? <form key={`${it.id}:${it.version}`} action={itemEditAction} className="space-y-4 rounded-2xl bg-tile p-4">
          {hid}<input type="hidden" name="version" value={it.version} />
          <h4 className="font-semibold">Редактирование материала</h4>
          <label className="block space-y-2"><span className="text-sm text-ink2">Тема</span><input className="input !bg-surface" name="topic" defaultValue={it.topic} required minLength={3} maxLength={300} /></label>
          <label className="block space-y-2"><span className="text-sm text-ink2">Хук</span><input className="input !bg-surface" name="hook" defaultValue={it.hook} maxLength={300} /></label>
          {colorFields}
          <div className="space-y-2"><h4 className="text-sm font-medium">Текст материала</h4>
          {it.kind === "email" ? <><a className="btn btn-primary" href={`/app/email/${it.id}`}>Открыть конструктор письма</a><input type="hidden" name="body" value={it.body}/><a className="btn btn-ghost" href={`/api/export/${it.id}/doc?as=file`}>Скачать HTML</a></> : ["seo", "guide"].includes(it.kind) ? <ArticleEditor itemId={it.id} kind={it.kind} initial={it.body} seo={it.seo} title={it.topic} imagePrice={rub(PRICES.image)} imagePriceKop={PRICES.image} free={false} editPrice={rub(PRICES.edit)} /> : <DraftBodyEditor itemId={it.id} initial={it.body} images={it.image_id ? [`/api/assets/${it.image_id}`] : []} kinds={[]} oneMessageTg={false} name={it.brand} price={rub(PRICES.edit)} kind={it.kind} storeKey={`calendar:${it.id}`} />}
          </div>
          <SubmitButton className="btn btn-accent">Сохранить изменения</SubmitButton>
          <p className="text-xs text-ink3">Сохранение не запускает публикацию. Материал обновится во всех разделах.</p>
        </form> : canWrite ? <form action={itemColorAction} className="space-y-3 rounded-2xl bg-tile p-4">{hid}{colorFields}<SubmitButton className="pill">Сохранить цвет</SubmitButton><p className="text-xs text-ink3">Текст опубликованного материала, материала в очереди или на генерации доступен только для просмотра.</p></form> : null}
        {canWrite && editable && it.factory_id && it.carousel?.slides?.length && !it.carousel.photo ? <details className="rounded-2xl bg-tile p-4"><summary className="cursor-pointer text-sm font-semibold">Редактировать слайды карусели</summary><div className="mt-4"><CarouselEditor key={`${it.id}:${it.version}`} itemId={it.id} factoryId={it.factory_id} slides={it.carousel.slides} style={it.carousel.style ?? "brand"} styles={CAROUSEL_STYLES} design={it.carousel.design} ret={openHref} editPrice={rub(PRICES.edit)} /></div></details> : null}

        <div className="flex flex-wrap items-center gap-2">
          {canPublish && (
            <form action={itemPublishAction}>{hid}
              <SubmitButton className="pill"><Send size={15} />{it.status === "failed" ? "Повторить публикацию" : "Опубликовать сейчас"}</SubmitButton></form>
          )}
        </div>

        {canWrite && editable && !it.draft && (
          <form action={itemRescheduleAction} className="flex flex-wrap items-end gap-2 rounded-2xl bg-tile p-4">
            {hid}
            <div><label className="label">Перенести на дату</label><input type="date" name="date" required defaultValue={it.planned ?? ""} min={today} className="input !w-auto !bg-surface" /></div>
            {it.status === "ready" && <div><label className="label">Время</label><input type="time" name="time" defaultValue={it.ptime ?? ""} className="input !w-auto !bg-surface" /></div>}
            <SubmitButton className="pill"><CalendarClock size={15} />Перенести</SubmitButton>
            {it.status === "ready" && <p className="w-full text-xs text-ink3">Если указать время, в этот момент материал сам уйдёт в каналы завода.</p>}
          </form>
        )}
      </div>
    </AutoModal>
  );
}
