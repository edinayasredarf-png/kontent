import { CHANNEL_LABELS } from "@/lib/publishing/catalog";
import {MaterialSourceContext} from "./MaterialSourceContext";
import { DraftProgress } from "./DraftProgress";
import { MaterialImageFields } from "./MaterialImageFields";
import { imageModels } from "@/lib/creator/models";
import { SlideEditor } from "./SlideEditor";
import Link from "next/link";
import { AlertTriangle, ImageIcon, Layers, RefreshCw, Send, CalendarPlus, Sparkles, Trash2 } from "lucide-react";
import { loadDrafts, type DraftItem } from "@/lib/drafts";
import { allocateDates } from "@/lib/plan";
import { q } from "@/lib/db";
import { IMAGE_KINDS } from "@/lib/item-images";
import { PRICES, tokens as rub } from "@/lib/wallet";
import { draftAttachImageAction, draftDiscardAction, draftImageGenAction, draftPublishAction, draftRemoveImageAction, draftReworkImageAction, draftToPlanAction, regenDraftAction, saveDraftTextAction, saveDraftPollAction } from "@/lib/draft-actions";
import { KIND } from "@/components/ui";
import { AutoModal } from "@/components/AutoModal";
import { DraftBodyEditor } from "@/components/DraftBodyEditor";
import { ArticleEditor } from "@/components/ArticleEditor";
import { PollEditor } from "@/components/PollEditor";
import { CarouselPanel } from "@/components/CarouselPanel";
import { cleanKit } from "@/lib/images";
import { ImagePicker } from "@/components/ImagePicker";
import { ImageSlot } from "@/components/ImageSlot";
import { SubmitButton } from "@/components/SubmitButton";

const CH_NAME = CHANNEL_LABELS;
const SLIDE_KINDS = ["carousel", "infographic"], NO_IMAGE = ["reels", "email", "guide", "poll"];

/**
 * Окно «Созданные материалы» поверх страницы: созданное сразу видно, его можно переписать, добавить изображение (там, где оно уместно)
 * и только потом отправить в контент-план (с датой и временем) или опубликовать сразу.
 * returnTo — страница, на которой открыто окно; к ней возвращаются после каждого действия.
 */
export async function DraftHost({ orgId, ids, returnTo, err, note, free, embedded = false }:  { orgId: string; ids: string[]; returnTo: string; err?: string; note?: string; free: boolean; embedded?: boolean }) {
  const items = await loadDrafts(orgId, ids);
  if (!items.length) return null;
  const models = items.some(it => IMAGE_KINDS.includes(it.kind)) ? await imageModels() : [];
  const fids = [...new Set(items.map((i) => i.factory_id))];
  const brands = await q<{ id: string; name: string; kit: unknown }>("select f.id,b.name,b.kit from kz_factories f join kz_brands b on b.id=f.brand_id where f.org_id=$1 and f.id = any($2::uuid[])", [orgId, fids]);
  const [times, dates] = await Promise.all([
    q<{ id: string; t: string | null }>("select id, schedule->'times'->>0 t from kz_factories where org_id=$1 and id = any($2::uuid[])", [orgId, fids]),
    Promise.all(fids.map(async (f) => [f, (await allocateDates(f, 1))[0] ?? ""] as const)),
  ]);
  const hid = (id: string) => (<><input type="hidden" name="id" value={id} /><input type="hidden" name="ret" value={returnTo} /><input type="hidden" name="drafts" value={items.map((x) => x.id).join(",")} /></>);
  const price = (kop: number) => (free ? "" : ` · ${rub(kop)}`);
  const priceOf = (kind: string) => (kind === "carousel" ? PRICES.carousel : kind === "seo" ? PRICES.seo : kind === "article" ? PRICES.article : kind === "reels" ? PRICES.reels : PRICES.post);

  const card = (it: DraftItem) => {
    const colors = (cleanKit(brands.find(brand => brand.id === it.factory_id)?.kit).colors ?? []).map(color => color.hex);
    const imageOk = IMAGE_KINDS.includes(it.kind);
    const ready = it.status === "ready";
    const date = dates.find(([f]) => f === it.factory_id)?.[1] ?? "";
    const time = times.find((t) => t.id === it.factory_id)?.t ?? "10:00";
    return (
      <article key={it.id} className="space-y-3 rounded-3xl bg-tile p-3">
        <div className="flex flex-wrap items-center gap-2"><span className="chip !bg-surface">{KIND[it.kind] ?? it.kind}</span><b className="min-w-0 flex-1 text-sm">{it.topic}</b></div>
        {!embedded && !returnTo.startsWith("/app/create") && <Link href={`/app/create?item=${it.id}`} className="link-btn text-sm">Доработать в создании контента</Link>}
        <MaterialSourceContext orgId={orgId} itemId={it.id}/>
        {!ready && it.status !== "failed" && <p className="rounded-2xl bg-surface p-3 text-sm text-ink2">Материал ещё создаётся. <Link href={`${returnTo}${returnTo.includes("?") ? "&" : "?"}draft=${items.map((x) => x.id).join(",")}`} className="font-semibold text-accent-ink">Обновить</Link></p>}
        {it.status === "failed" && (
          <form action={regenDraftAction} className="flex flex-wrap items-center gap-2 rounded-2xl bg-bad-soft p-3 text-sm text-bad">{hid(it.id)}<AlertTriangle size={15} />{it.generation_error || "Не удалось создать материал."}
            <SubmitButton className="pill pill-sm !text-ink"><RefreshCw size={13} />Создать заново{price(priceOf(it.kind))}</SubmitButton></form>
        )}
        {ready && (
          <>
            {SLIDE_KINDS.includes(it.kind) ? (
              it.kind === "carousel" && it.carousel && it.slides.length > 0 ? (
                <div className="space-y-2">
                  <CarouselPanel caption={it.body} colors={colors} itemId={it.id} factoryId={it.factory_id}
                    meta={{ slides: it.carousel.slides as never, style: it.carousel.style as never, custom: it.carousel.custom, design: it.carousel.design, photo: it.carousel.photo }} assets={it.slides.map((id) => ({ id }))} editable free={free} ret={`${returnTo}${returnTo.includes("?") ? "&" : "?"}draft=${items.map((x) => x.id).join(",")}`} />
                  {it.carousel.photo ? <p className="rounded-2xl bg-surface p-3 text-xs text-ink2">Карусель с картинками из Студии. Чтобы сделать новую, откройте <Link href="/app/create?type=carousel" className="text-accent hover:underline">панель создания</Link>; текст слайда можно поправить визуальным редактором выше.</p> : (
                  <form action={regenDraftAction} className="flex flex-wrap items-center gap-2 rounded-2xl bg-surface p-3 text-xs text-ink2">{hid(it.id)}
                    <SubmitButton data-confirm="Пересобрать всю карусель заново? Тексты и слайды будут созданы с нуля, правки пропадут." data-confirm-ok="Пересобрать" className="pill pill-sm"><RefreshCw size={13} />Пересобрать всю карусель{price(priceOf(it.kind))}</SubmitButton>
                    <span className="text-ink3">С нуля, по теме материала. Если нужно поправить отдельные слайды, используйте редактор выше.</span></form>)}
                </div>
              ) : (
              <div className="space-y-2 rounded-2xl bg-surface p-3">
                <div className="flex gap-2 overflow-x-auto">{it.slides.slice(0, 10).map((sid) => /* eslint-disable-next-line @next/next/no-img-element */ <img key={sid} src={`/api/assets/${sid}`} alt="" className="h-40 w-auto shrink-0 rounded-xl border border-line" />)}</div>
                {it.body && <p className="whitespace-pre-wrap text-sm text-ink2">{it.body.slice(0, 600)}</p>}
                <p className="text-xs text-ink3">Инфографику можно править в плане завода, после «В контент-план».</p>
              </div>
              )
            ) : (
              <form action={it.kind === "poll" ? saveDraftPollAction : saveDraftTextAction} className="space-y-2">
                {hid(it.id)}
                {it.kind === "poll"
                  ? <PollEditor itemId={it.id} lead={it.body} poll={it.poll} kinds={it.channels.filter((c) => c.on).map((c) => c.kind)} name={brands.find((b) => b.id === it.factory_id)?.name ?? "Ваш канал"} price={free ? "" : rub(PRICES.edit)} />
                  : it.kind === "email" ? <><a className="btn btn-primary" href={`/app/email/${it.id}`}>Открыть конструктор письма</a><input type="hidden" name="body" value={it.body}/><a className="btn btn-ghost" href={`/api/export/${it.id}/doc?as=file`}>Скачать HTML</a></> : ["seo", "guide"].includes(it.kind)
                  ? <ArticleEditor itemId={it.id} kind={it.kind} initial={it.body} seo={it.seo} title={it.topic} imagePrice={rub(PRICES.image)} imagePriceKop={PRICES.image} free={free} lead={it.lead} brandName={brands.find((b) => b.id === it.factory_id)?.name ?? ""} editPrice={free ? "" : rub(PRICES.edit)} imgOpts={it.imgOpts} />
                  : <DraftBodyEditor itemId={it.id} storeKey={it.id} initial={it.body} images={it.slides.length ? it.slides.map((sid) => `/api/assets/${sid}`) : it.image_id ? [`/api/assets/${it.image_id}`] : []}
                      kinds={it.channels.filter((c) => c.on).map((c) => c.kind)} oneMessageTg={!!process.env.APP_URL?.trim()} name={brands.find((b) => b.id === it.factory_id)?.name ?? "Ваш канал"} price={free ? "" : rub(PRICES.edit)} kind={it.kind} />}
                <div className="flex flex-wrap items-center gap-2">
                  <SubmitButton className="pill pill-sm">Сохранить текст</SubmitButton>
                  <SubmitButton formAction={regenDraftAction} data-confirm="Переписать материал заново? Текущий текст заменится новым, это платная генерация." data-confirm-ok="Переписать" className="pill pill-sm"><RefreshCw size={13} />Переделать заново{price(priceOf(it.kind))}</SubmitButton>
                </div>
              </form>
            )}

            {imageOk ? (
              <div className="space-y-2 rounded-2xl bg-surface p-3">
                <b className="text-xs font-semibold text-ink2">Изображение к посту</b>
                {it.image_error && <p className="flex items-center gap-1.5 text-xs text-warn"><AlertTriangle size={13} />{it.image_error}</p>}
                {it.image_id && (
                  <>
                    <SlideEditor itemId={it.id} colors={colors} targets={[{key: "image", label: "Править картинку", assetId: it.image_id}]} />
                    <ImageSlot src={`/api/assets/${it.image_id}`} alt="Изображение к материалу" replaceAction={draftAttachImageAction} removeAction={draftRemoveImageAction} fields={hid(it.id)} />
                    <form action={draftReworkImageAction} className="flex flex-wrap items-center gap-2">
                      {hid(it.id)}
                      <input name="instruction" maxLength={400} placeholder="Доработать ИИ: убрать фон, добавить тёплые тона…" className="input min-w-[12rem] flex-1 !bg-tile text-xs" />
                      <SubmitButton className="pill pill-sm !bg-accent !text-white"><Sparkles size={13} />Доработать{price(PRICES.image)}</SubmitButton>
                    </form>
                  </>
                )}
                {!it.image_id && (
                  <form action={draftAttachImageAction} className="flex flex-wrap items-center gap-2">
                    {hid(it.id)}
                    <ImagePicker label="Прикрепить своё изображение" className="min-w-0" />
                    <SubmitButton className="pill pill-sm">Загрузить</SubmitButton>
                  </form>
                )}
                <form action={draftImageGenAction} className="space-y-3">
                  {hid(it.id)}
                  <MaterialImageFields models={models} />
                  <SubmitButton className="pill pill-sm"><ImageIcon size={13} />{it.image_id ? "Создать заново" : "Создать картинку ИИ"}{price(PRICES.image)}</SubmitButton>
                </form>
              </div>
            ) : !SLIDE_KINDS.includes(it.kind) && (
              <p className="rounded-2xl bg-surface p-3 text-xs text-ink3">{NO_IMAGE.includes(it.kind) ? "К этому формату изображение не прикрепляется: оно не публикуется вместе с материалом." : ""}</p>
            )}

            <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-surface p-3">
              <form className="contents">
                {hid(it.id)}
                <fieldset className="w-full">
                  <legend className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold"><Send size={13} />Куда опубликовать</legend>
                  {it.channels.length ? (
                    <div className="flex flex-wrap gap-2">
                      {it.channels.map((c) => (
                        <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded-full bg-tile px-3 py-1.5 text-sm has-[:checked]:bg-accent-soft has-[:checked]:text-accent-ink">
                          <input type="checkbox" name="ch" value={c.id} defaultChecked={c.on} className="size-4 accent-[var(--accent)]" />
                          {c.title} <span className="text-xs text-ink3">{CH_NAME[c.kind] ?? c.kind}</span>
                        </label>
                      ))}
                    </div>
                  ) : <p className="flex items-center gap-1.5 text-xs text-warn"><AlertTriangle size={13} />Нет подключённых каналов. Подключите их в разделе «Каналы».</p>}
                  <p className="mt-1 text-xs text-ink3">Отмечены каналы завода по умолчанию; можно выбрать любые из подключённых.</p>
                </fieldset>
                <details className="group">
                  <summary className="btn btn-accent !py-2 cursor-pointer list-none"><CalendarPlus size={15} />В контент-план</summary>
                  <div className="mt-3 flex flex-wrap items-end gap-2 rounded-2xl bg-tile p-3">
                    <div><label className="label">Дата публикации</label><input type="date" name="date" required defaultValue={date} min={new Date().toISOString().slice(0, 10)} className="input !w-auto !bg-surface" /></div>
                    <div><label className="label">Время</label><input type="time" name="time" required defaultValue={time} className="input !w-auto !bg-surface" /></div>
                    <SubmitButton formAction={draftToPlanAction} className="btn !py-2">Поставить в план</SubmitButton>
                    <p className="w-full text-xs text-ink3">В выбранное время материал сам уйдёт в отмеченные каналы. Время по часовому поясу завода.</p>
                  </div>
                </details>
                <SubmitButton formAction={draftPublishAction} formNoValidate data-confirm="Опубликовать сейчас в отмеченные каналы?" data-confirm-ok="Опубликовать" className="pill"><Send size={15} />Опубликовать сейчас</SubmitButton>
              </form>
              <form action={draftDiscardAction} className="ml-auto">{hid(it.id)}<SubmitButton data-confirm="Удалить этот материал? Вернуть его будет нельзя." className="grid size-10 place-items-center rounded-full bg-bad-soft text-bad hover:opacity-80" title="Удалить черновик" aria-label="Удалить черновик"><Trash2 size={15} /></SubmitButton></form>
            </div>
          </>
        )}
      </article>
    );
  };

  const content = (
      <div className="space-y-4">
        <DraftProgress active={items.some(it => ["approved", "generating"].includes(it.status) || it.generation_pending)} />
        {err && <p className="flex items-center gap-2 rounded-2xl bg-bad-soft px-4 py-3 text-sm text-bad"><AlertTriangle size={16} />{err}</p>}
        {note && <p className="rounded-2xl bg-accent-soft px-4 py-3 text-sm text-accent-ink">{note}</p>}
        <p className="flex items-center gap-2 text-xs text-ink3"><Layers size={13} />Материал пока в черновиках: в плане и публикациях его нет. Посмотрите, при необходимости поправьте, затем отправьте в план или опубликуйте.</p>
        {items.map(card)}
      </div>
  );
  if (embedded) return <section aria-label="Редактирование и публикация" className="mt-6 w-full max-w-[850px]">{content}</section>;
  return <AutoModal title={items.length > 1 ? `Созданные материалы (${items.length})` : "Созданный материал"} closeHref={returnTo}>{content}</AutoModal>;
}
