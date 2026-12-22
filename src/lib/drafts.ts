import { one, q } from "./db";
import { buildItem, buildImage, enqueue, processQueue } from "./pipeline";
import { cleanHtml } from "./seo";
import { SITE_CHANNELS, ARTICLE_ONLY } from "./publishing";
import { uuidList } from "./util-ids";
import { cleanSettings } from "./postsettings";
import { cleanKit } from "./images";

type Result = { ok: true; note?: string } | { ok: false; error: string };

/** SQL-условие «материал — черновик»: созданный вручную и ещё не отправленный в план или публикацию. Черновики не видны в плане, календаре и публикациях. */
export const DRAFT = "coalesce((meta->>'draft')::boolean,false)";

export interface ChannelOpt { id: string; title: string; kind: string; on: boolean }

export interface DraftItem {
  id: string; factory_id: string; kind: string; topic: string; body: string; status: string; image_id: string | null;
  generation_pending: boolean; generation_error: string | null; image_error: string | null; own_image: boolean; slides: string[]; channels: ChannelOpt[]; carousel: { slides: { title: string; body: string; layout?: string }[]; style: string; custom: number[]; design: { color?: string; font?: string; format?: string }; /** создана в студии с картинками нейросети */ photo?: boolean } | null; seo: { title?: string; description?: string; slug?: string } | null; poll: { question: string; options: string[]; mode?: "options" | "open"; multi?: boolean } | null; lead: import("./lead-magnet").LeadMeta | null;
  /** Умолчания для картинок к разделам статьи: стиль серии, логотип (есть ли он у бренда, включён ли в настройках завода), место и размер. */
  imgOpts: { style: string; hasLogo: boolean; logo: boolean; pos: string; scale: number };
}

/** Материалы окна «Созданное»: только черновики этой организации, в порядке создания. */
export async function loadDrafts(orgId: string, ids: string[]): Promise<DraftItem[]> {
  if (!ids.length) return [];
  const rows = await q<Omit<DraftItem, "slides" | "channels" | "carousel" | "seo" | "poll" | "lead" | "imgOpts"> & { brand_id: string; brief: unknown; kit: unknown; img_style: string | null; has_logo: boolean; lead_meta: import("./lead-magnet").LeadMeta | null; chan_ids: string[] | null; poll_meta: { question?: string; options?: string[]; mode?: "options" | "open"; multi?: boolean } | null; seo_meta: { title?: string; description?: string; slug?: string } | null; carousel_meta: { slides?: { title: string; body: string; layout?: string }[]; style?: string; custom?: number[]; design?: { color?: string; font?: string; format?: string }; photo?: unknown } | null }>(
    `select i.id,i.factory_id,i.brand_id,f.brief,(select kit from kz_brands where id=i.brand_id and org_id=i.org_id) kit,i.meta->>'imgStyle' img_style,exists(select 1 from kz_assets a where a.brand_id=i.brand_id and a.org_id=i.org_id and a.kind='logo') has_logo,i.kind,i.topic,i.body,i.status,i.image_id,coalesce((i.meta->>'generationPending')::boolean,false) generation_pending,i.meta->>'generationError' generation_error,i.meta->>'imageError' image_error,i.meta->'carousel' carousel_meta,i.meta->'seo' seo_meta,i.meta->'poll' poll_meta,i.meta->'lead' lead_meta,coalesce((i.meta->>'imageOwn')::boolean,false) own_image,
            case when jsonb_array_length(coalesce(i.meta->'channelIds','[]'::jsonb))>0 then array(select jsonb_array_elements_text(i.meta->'channelIds')::uuid) else f.channel_ids end chan_ids
       from kz_content_items i left join kz_factories f on f.id=i.factory_id and f.org_id=i.org_id and f.brand_id=i.brand_id
      where i.org_id=$1 and i.id = any($2::uuid[]) and ${DRAFT.replace(/meta/g, "i.meta")} order by i.created_at`, [orgId, ids]);
  const slides = await q<{ id: string; item_id: string }>("select id,item_id from kz_assets where org_id=$1 and position>=0 and item_id = any($2::uuid[]) order by item_id,position", [orgId, rows.map((r) => r.id)]);
  const all = await q<{ id: string; brand_id: string; title: string; kind: string }>("select id,brand_id,title,kind from kz_channels where org_id=$1 and status='active' order by created_at", [orgId]);
  return rows.map(({ chan_ids, carousel_meta, seo_meta, poll_meta, lead_meta, brief, kit, img_style, has_logo, brand_id, ...r }) => {
    const seo = r.kind === "seo";
    const st = cleanSettings(brief), k = cleanKit(kit);
    const imgOpts = { style: img_style || st.imgStyle || k.style || "illustration", hasLogo: has_logo, logo: has_logo && st.imgLogo, pos: st.imgLogoPos, scale: st.imgLogoScale };
    const opts = all.filter((c) => c.brand_id === brand_id && (seo ? SITE_CHANNELS.includes(c.kind) : !ARTICLE_ONLY.includes(c.kind)));
    return { ...r, slides: slides.filter((x) => x.item_id === r.id).map((x) => x.id), channels: opts.map((c) => ({ ...c, on: (chan_ids ?? []).includes(c.id) })), carousel: carousel_meta?.slides ? { slides: carousel_meta.slides, style: carousel_meta.style ?? "brand", custom: carousel_meta.custom ?? [], design: carousel_meta.design ?? {}, photo: !!carousel_meta.photo } : null, seo: seo_meta ? { title: seo_meta.title, description: seo_meta.description, slug: seo_meta.slug } : null, poll: poll_meta?.question ? { question: poll_meta.question, options: poll_meta.options ?? [], mode: poll_meta.mode, multi: poll_meta.multi } : null, lead: lead_meta?.headline ? lead_meta : null, imgOpts };
  });
}

export const FACTORY_DRAFT_PAGE_SIZE = 20;

export async function listFactoryDrafts(orgId: string, factoryId: string, page: number): Promise<{ id: string; kind: string; topic: string; status: string }[]> {
  return q(`select id,kind,topic,status from kz_content_items where org_id=$1 and factory_id=$2 and ${DRAFT} order by created_at desc,id desc limit $3 offset $4`, [orgId, factoryId, FACTORY_DRAFT_PAGE_SIZE + 1, (page - 1) * FACTORY_DRAFT_PAGE_SIZE]);
}

export async function saveDraftBody(orgId: string, id: string, text: string): Promise<Result> {
  const it = await one<{ kind: string }>(`select kind from kz_content_items where id=$1 and org_id=$2 and ${DRAFT}`, [id, orgId]);
  if (!it) return { ok: false, error: "Черновик не найден" };
  if (it.kind === "email") return {ok:false,error:"Откройте конструктор письма для редактирования"};
  const body = ["seo", "guide"].includes(it.kind) ? cleanHtml(text) : text.trim().slice(0, 20000);
  await q("update kz_content_items set body=$3, updated_at=now() where id=$1 and org_id=$2", [id, orgId, body]);
  return { ok: true };
}

/** Переделать материал заново: тот же заход, новая генерация (платная, как создание). */
export async function regenDraft(orgId: string, id: string): Promise<Result> {
  if (await one("select 1 from kz_content_items where id=$1 and org_id=$2 and meta->'carousel'->'photo' is not null", [id, orgId])) return { ok: false, error: "Карусель с картинками пересоздаётся в Студии каруселей: так вы не потеряете нарисованные слайды" };
  const r = await one<{ id: string }>(`update kz_content_items set status='approved', updated_at=now() where id=$1 and org_id=$2 and ${DRAFT} and status in ('ready','failed','approved','idea') returning id`, [id, orgId]);
  if (!r) return { ok: false, error: "Черновик не найден" };
  const b = await buildItem(orgId, id);
  return b.ok ? { ok: true } : { ok: false, error: b.error ?? "Не удалось создать материал" };
}

export async function imageForDraft(orgId: string, id: string, prompt: string, options?: Parameters<typeof buildImage>[3]): Promise<Result> {
  const it = await one<{ id: string }>(`select id from kz_content_items where id=$1 and org_id=$2 and ${DRAFT}`, [id, orgId]);
  if (!it) return { ok: false, error: "Черновик не найден" };
  const r = await buildImage(orgId, id, prompt.trim() || undefined, options);
  return r.ok ? { ok: true } : { ok: false, error: r.error };
}

/**
 * «В контент-план»: материал получает дату и время выхода (по часовому поясу завода) и перестаёт быть черновиком.
 * Время хранится как момент публикации: воркер выпустит материал в каналы завода, когда оно наступит.
 */
export async function draftToPlan(orgId: string, id: string, date: string, time: string): Promise<Result> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: "Выберите дату" };
  if (!/^\d{2}:\d{2}$/.test(time)) return { ok: false, error: "Укажите время публикации" };
  const it = await one<{ tz: string | null; pub_at: string; future: boolean }>(
    `select f.schedule->>'tz' tz, to_char((($3 || ' ' || $4)::timestamp at time zone coalesce(f.schedule->>'tz','Europe/Moscow')) at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') pub_at,
            (($3 || ' ' || $4)::timestamp at time zone coalesce(f.schedule->>'tz','Europe/Moscow')) > now() future
       from kz_content_items i join kz_factories f on f.id=i.factory_id where i.id=$1 and i.org_id=$2 and ${DRAFT.replace(/meta/g, "i.meta")} and i.status='ready'`, [id, orgId, date, time]);
  if (!it) return { ok: false, error: "Материал ещё создаётся или не найден" };
  if (!it.future) return { ok: false, error: "Это время уже прошло. Выберите будущие дату и время или нажмите «Опубликовать сейчас»" };
  await q("update kz_content_items set planned_for=$3::date, meta = (meta - 'draft') || jsonb_build_object('publishAt',$4::text), updated_at=now() where id=$1 and org_id=$2", [id, orgId, date, it.pub_at]);
  return { ok: true };
}

export async function draftPublishNow(orgId: string, id: string): Promise<Result> {
  const it = await one<{ id: string }>(`select id from kz_content_items where id=$1 and org_id=$2 and ${DRAFT} and status='ready'`, [id, orgId]);
  if (!it) return { ok: false, error: "Материал ещё создаётся или не найден" };
  await q("update kz_content_items set planned_for=current_date, meta = meta - 'draft', updated_at=now() where id=$1 and org_id=$2", [id, orgId]);
  const e = await enqueue(orgId, id);
  if (!e.ok) { await q("update kz_content_items set meta = meta || '{\"draft\":true}'::jsonb, planned_for=null where id=$1", [id]); return { ok: false, error: e.error ?? "Не удалось поставить в очередь" }; }
  await processQueue(10, id);
  return { ok: true };
}

export async function discardDraft(orgId: string, id: string): Promise<void> {
  const it = await one<{ image_id: string | null }>(`delete from kz_content_items where id=$1 and org_id=$2 and ${DRAFT} returning image_id`, [id, orgId]);
  if (it?.image_id) await q("delete from kz_assets where id=$1 and org_id=$2", [it.image_id, orgId]);
}

const EDITABLE_ITEM = ["idea", "approved", "ready", "failed", "rejected"];

/** Перенос выхода материала из окна: дата всегда; время — только для готового (тогда он уйдёт в каналы завода в этот момент). */
export async function rescheduleItem(orgId: string, id: string, date: string, time: string): Promise<Result> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: "Выберите дату" };
  const it = await one<{ status: string }>("select status from kz_content_items where id=$1 and org_id=$2", [id, orgId]);
  if (!it) return { ok: false, error: "Материал не найден" };
  if (!EDITABLE_ITEM.includes(it.status)) return { ok: false, error: "Этот материал уже в очереди или опубликован: перенести его нельзя" };
  if (it.status === "ready" && /^\d{2}:\d{2}$/.test(time)) {
    const r = await draftToPlanAny(orgId, id, date, time);
    return r;
  }
  await q("update kz_content_items set planned_for=$3::date, updated_at=now() where id=$1 and org_id=$2", [id, orgId, date]);
  return { ok: true };
}

async function draftToPlanAny(orgId: string, id: string, date: string, time: string): Promise<Result> {
  const it = await one<{ pub_at: string; future: boolean }>(
    `select to_char((($3 || ' ' || $4)::timestamp at time zone coalesce(f.schedule->>'tz','Europe/Moscow')) at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') pub_at,
            (($3 || ' ' || $4)::timestamp at time zone coalesce(f.schedule->>'tz','Europe/Moscow')) > now() future
       from kz_content_items i join kz_factories f on f.id=i.factory_id where i.id=$1 and i.org_id=$2`, [id, orgId, date, time]);
  if (!it) return { ok: false, error: "Материал не найден" };
  if (!it.future) return { ok: false, error: "Это время уже прошло. Выберите будущие дату и время или нажмите «Опубликовать сейчас»" };
  await q("update kz_content_items set planned_for=$3::date, meta = meta || jsonb_build_object('publishAt',$4::text), updated_at=now() where id=$1 and org_id=$2", [id, orgId, date, it.pub_at]);
  return { ok: true };
}

export async function publishItemNow(orgId: string, id: string): Promise<Result> {
  const e = await enqueue(orgId, id);
  if (!e.ok) return { ok: false, error: e.error ?? "Не удалось поставить в очередь" };
  await q("update kz_content_items set meta = meta - 'publishAt' where id=$1 and org_id=$2", [id, orgId]);
  await processQueue(10, id);
  return { ok: true };
}

/** Итог только что выполненной публикации: по каждому каналу — успех, ошибка или «опубликовано, но…» (например, картинка не загрузилась). */
export async function publishReport(orgId: string, id: string): Promise<{ ok: boolean; note?: string; error?: string }> {
  const rows = await q<{ status: string; error: string | null; channel: string; kind: string }>(
    `select p.status,p.error,ch.title channel,ch.kind from kz_publications p join kz_channels ch on ch.id=p.channel_id where p.item_id=$1 and p.org_id=$2 order by p.created_at`, [id, orgId]);
  if (!rows.length) return { ok: true, note: "Отправлено в публикацию." };
  const kind = (k: string) => ({ vk: "VK", telegram: "Telegram", max: "MAX", wordpress: "WordPress" } as Record<string, string>)[k] ?? k;
  const nm = (r: { channel: string; kind: string }) => `${r.channel} (${kind(r.kind)})`;
  const list = (f: (r: (typeof rows)[number]) => boolean, fmt: (r: (typeof rows)[number]) => string) => rows.filter(f).map(fmt).join("; ");
  const okAll = list((r) => r.status === "published" && !r.error, nm);
  const warn = list((r) => r.status === "published" && !!r.error, (r) => `${nm(r)} — ${r.error}`);
  const bad = list((r) => r.status === "failed", (r) => `${nm(r)} — ${r.error ?? "ошибка"}`);
  const queued = list((r) => ["queued", "sending"].includes(r.status), nm);
  const parts = [okAll && `Опубликовано: ${okAll}`, warn && `Опубликовано, но: ${warn}`, queued && `В очереди (отправка займёт до нескольких минут, статус виден в «Публикациях»): ${queued}`, bad && `Не опубликовалось: ${bad}`].filter(Boolean);
  return bad ? { ok: false, error: parts.join(". ") } : { ok: true, note: parts.join(". ") + "." };
}

/** Каналы, выбранные в окне материала: запоминаются в самом материале и имеют приоритет над настройкой завода. */
export async function setItemChannels(orgId: string, id: string, ids: string[]): Promise<Result> {
  const ok = await q<{ id: string }>("select id from kz_channels where org_id=$1 and status='active' and id = any($2::uuid[]) and brand_id=(select brand_id from kz_content_items where id=$3 and org_id=$1)", [orgId, uuidList(ids), id]);
  if (!ok.length) return { ok: false, error: "Выберите хотя бы один канал публикации" };
  await q("update kz_content_items set meta = meta || jsonb_build_object('channelIds', $3::jsonb), updated_at=now() where id=$1 and org_id=$2", [id, orgId, JSON.stringify(ok.map((c) => c.id))]);
  return { ok: true };
}
