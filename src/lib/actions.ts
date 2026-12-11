"use server";
import { socialChannelCredentials } from "./social-channel-credentials";
import {planBases} from "./plan-bases";
import { vkChannelCredentials } from "./vk-channel-token";
import { orgPlan } from "./plan-catalog";
import { clientIpFromHeaders } from "./proxy-trust";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { diagnose } from "./errors";
import { performReset, requestReset } from "./reset";
import { canWrite, login, logout, register, requireCtx, safeNext, switchOrg, type Ctx } from "./auth";
import { cookies, headers } from "next/headers";
import { one, q, tx } from "./db";
import { PLANS } from "./plans";
import { AI_TASKS, saveRoute, type AiTask } from "./ai";
import { buildImage, buildItem, buildPlan, enqueue, processQueue } from "./pipeline";
import { cleanKit, describeImage } from "./images";
import { loadAsset } from "./assets";
import { can as canManage0 } from "./roles";
import { cleanHtml, slugify } from "./seo";
import { open, seal } from "./crypto";
import { NICHES } from "./niches";
import { cleanSettings } from "./postsettings";
import { providerFor } from "./publishing";

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** Подключение и удаление каналов (токены, пароли): владелец и администратор. */
async function manager(): Promise<Ctx> {
  const c = await requireCtx();
  if (!canManage0(c.org.role, "manage")) throw new Error("Недостаточно прав: каналы подключают владелец и администратор");
  return c;
}

async function writer(): Promise<Ctx> {
  const c = await requireCtx();
  if (!canWrite(c.org.role)) throw new Error("Недостаточно прав");
  return c;
}

// ---------- auth ----------
/** IP клиента: за нашим прокси — из подписанного заголовка (см. proxy-trust), на прямом Vercel — первый адрес в x-forwarded-for. Это ограничитель, а не единственная защита. */
async function clientIp() {
  return clientIpFromHeaders(await headers());
}

// redirect() в Next — это исключение, поэтому ловим только ошибки до него
export async function loginAction(_: unknown, f: FormData) {
  let r: { error?: string };
  try { r = await login(s(f, "email"), s(f, "password"), await clientIp()); }
  catch (e) { console.error("[login]", e); return { error: diagnose(e) }; }
  if (r.error) return r;
  redirect(safeNext(s(f, "next")));
}
export async function registerAction(_: unknown, f: FormData) {
  if (f.get("terms") !== "on") return { error: "Примите пользовательское соглашение" };
  let r: { error?: string };
  try { r = await register(s(f, "email"), s(f, "password"), s(f, "name"), s(f, "org"), (await cookies()).get("lt_ref")?.value, await clientIp(), f.get("consent") === "on"); }
  catch (e) { console.error("[register]", e); return { error: diagnose(e) }; }
  if (r.error) return r;
  redirect(safeNext(s(f, "next")));
}
export async function logoutAction() { await logout(); redirect("/login"); }
export async function switchOrgAction(f: FormData) { await switchOrg(s(f, "org")); redirect("/app"); }

// ---------- brands ----------
/** Положение, размер и отступ логотипа на картинках бренда (блок «Логотип»). */
export async function saveLogoPlacementAction(brandId: string, pos: string, scale: number, margin: number): Promise<{ ok: true } | { ok: false; error: string }> {
  const c = await writer();
  const k = cleanKit({ logoPos: pos as never, logoScale: scale, logoMargin: margin });
  const r = await q("update kz_brands set kit = coalesce(kit,'{}'::jsonb) || jsonb_build_object('logoPos',$3::text,'logoScale',$4::int,'logoMargin',$5::int) where id=$1 and org_id=$2 returning id", [brandId, c.org.id, k.logoPos, k.logoScale, k.logoMargin]);
  if (!r.length) return { ok: false, error: "Бренд не найден" };
  revalidatePath(`/app/brands/${brandId}`);
  return { ok: true };
}

export async function saveBrand(_: unknown, f: FormData) {
  const c = await writer();
  const id = s(f, "id");
  const list = (k: string) => s(f, k).split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
  const rules = JSON.stringify({ forbidden: list("forbidden"), competitors: list("competitors") });
  if ((!id || f.has("name")) && !s(f, "name")) return { error: "Укажите название" };
  if (id && f.get("color_invalid") === "1") return { error: "Проверьте код цвета: нужен формат #RRGGBB или #RGB" };
  if (id) {
    // 6 слотов цвета; включённые отмечены флажком (у <input type=color> «пустого» значения нет)
    const colors = [0, 1, 2, 3, 4, 5].filter((i) => f.get(`color_on_${i}`) === "on").map((i) => ({ hex: s(f, `color_hex_${i}`), name: s(f, `color_name_${i}`) }));
    // положение и размер логотипа настраиваются в блоке «Логотип», в этой форме их нет: берём сохранённые
    const prev = cleanKit((await one<{ kit: unknown }>("select kit from kz_brands where id=$1 and org_id=$2", [id, c.org.id]))?.kit);
    const kit = f.has("kit_present") ? JSON.stringify(cleanKit({
      colors,
      fonts: s(f, "fonts"), font: s(f, "font"), style: s(f, "style"), styleNotes: s(f, "styleNotes"), imageMust: s(f, "imageMust"), imageNever: s(f, "imageNever"),
      aspect: s(f, "aspect"), logoPos: f.has("logoPos") ? (s(f, "logoPos") as never) : prev.logoPos, logoScale: f.has("logoScale") ? Number(s(f, "logoScale")) : prev.logoScale, logoMargin: prev.logoMargin,
    })) : null;
    await q("update kz_brands set name=coalesce($3,name),description=$4,audience=$5,tone=$6,rules=rules || $7::jsonb,kit=coalesce($8::jsonb,kit) where id=$1 and org_id=$2",
      [id, c.org.id, f.has("name") ? s(f, "name") : null, s(f, "description"), s(f, "audience"), s(f, "tone") || "professional", rules, kit]);
    revalidatePath(`/app/brands/${id}`);
    return { ok: "Сохранено" };
  } else {
    const lim = c.org.unlimited ? null : (await orgPlan(c.org.id)).brands;
    const n = Number((await one<{ n: string }>("select count(*) n from kz_brands where org_id=$1", [c.org.id]))!.n);
    if (lim !== null && n >= lim) return { error: `Тариф «${(await orgPlan(c.org.id)).name}»: максимум брендов — ${lim}. Повысьте тариф.` };
    await q("insert into kz_brands(org_id,name,description,audience,tone,rules) values($1,$2,$3,$4,$5,$6)",
      [c.org.id, s(f, "name"), s(f, "description"), s(f, "audience"), s(f, "tone") || "professional", rules]);
  }
  revalidatePath("/app/brands");
  redirect("/app/brands");
}

// ---------- brand assets & images ----------
export async function deleteAssetAction(f: FormData) {
  const c = await writer();
  const a = await one<{ brand_id: string }>("delete from kz_assets where id=$1 and org_id=$2 and kind<>'generated' returning brand_id", [s(f, "id"), c.org.id]);
  if (a) revalidatePath(`/app/brands/${a.brand_id}`);
}

export async function redescribeAssetAction(f: FormData) {
  const c = await writer();
  const a = await loadAsset(c.org.id, s(f, "id"));
  if (!a || (a.kind !== "reference" && a.kind !== "product")) return;
  try { await q("update kz_assets set note=$2 where id=$1", [a.id, await describeImage({ data: a.data, mime: a.mime }, a.kind)]); } catch { /* останется без описания, пользователь увидит кнопку снова */ }
  revalidatePath("/app/brands", "layout");
}

export async function generateImageAction(f: FormData) {
  const c = await writer();
  const fid = s(f, "factory");
  const r = await buildImage(c.org.id, s(f, "id"), s(f, "prompt"));
  revalidatePath("/app", "layout");
  if (!r.ok) redirect(`/app/factories/${fid}?err=${encodeURIComponent(r.error)}`);
}

export async function removeImageAction(f: FormData) {
  const c = await writer();
  const it = await one<{ image_id: string | null }>("update kz_content_items set image_id=null where id=$1 and org_id=$2 returning (select image_id from kz_content_items where id=$1) image_id", [s(f, "id"), c.org.id]);
  if (it?.image_id) await q("delete from kz_assets where id=$1 and org_id=$2", [it.image_id, c.org.id]);
  revalidatePath("/app", "layout");
}

// ---------- factories ----------
export async function saveFactory(_: unknown, f: FormData) {
  const c = await writer();
  const brandChoice = s(f, "brand_id");
  const newBrand = s(f, "new_brand_name").slice(0, 120);
  if (brandChoice === "new" && !newBrand) return { error: "Укажите название нового бренда" };
  if (brandChoice !== "new" && !/^[0-9a-f-]{36}$/i.test(brandChoice)) return { error: "Выберите бренд" };
  if (!s(f, "name")) return { error: "Укажите название завода" };
  const plan = await orgPlan(c.org.id);
  const formats = f.getAll("formats").map(String).filter(Boolean);
  const days = f.getAll("days").map(Number);
  const times = s(f, "times").split(",").map((x) => x.trim()).filter((x) => /^\d{2}:\d{2}$/.test(x));
  const schedule = JSON.stringify({ days: days.length ? days : [1, 2, 3, 4, 5], times: times.length ? times : ["10:00"], tz: "Europe/Moscow" });
  const result = await tx(async run => {
    await run("select id from kz_orgs where id=$1 for update", [c.org.id]);
    const [counts] = await run<{ factories: string; brands: string }>("select (select count(*) from kz_factories where org_id=$1) factories,(select count(*) from kz_brands where org_id=$1) brands", [c.org.id]);
    if (!c.org.unlimited && plan.factories !== null && Number(counts.factories) >= plan.factories) return { error: `Тариф «${plan.name}»: максимум заводов — ${plan.factories}` };
    let brandId = brandChoice;
    if (brandChoice === "new") {
      if (!c.org.unlimited && plan.brands !== null && Number(counts.brands) >= plan.brands) return { error: `Тариф «${plan.name}»: максимум брендов — ${plan.brands}` };
      const [brand] = await run<{ id: string }>("insert into kz_brands(org_id,name) values($1,$2) returning id", [c.org.id, newBrand]);
      brandId = brand.id;
    } else {
      const [brand] = await run("select id from kz_brands where id=$1 and org_id=$2 for key share", [brandId, c.org.id]);
      if (!brand) return { error: "Бренд не найден" };
    }
    const [factory] = await run<{ id: string }>(
      `insert into kz_factories(org_id,brand_id,name,niche,product,formats,schedule,approval,autopublish,brief)
       values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
      [c.org.id, brandId, s(f, "name"), s(f, "niche"), s(f, "product"), formats.length ? formats : ["post"], schedule,
       s(f, "approval") === "auto" ? "auto" : "manual", f.get("autopublish") === "on",
       JSON.stringify(NICHES[s(f, "niche_key")] ? cleanSettings(NICHES[s(f, "niche_key")].settings) : {})],
    );
    return { id: factory.id };
  });
  if ("error" in result) return { error: result.error };
  revalidatePath("/app/brands");
  revalidatePath("/app/factories");
  redirect(`/app/factories/${result.id}`);
}

export async function toggleFactory(f: FormData) {
  const c = await writer();
  await q("update kz_factories set status=case when status='active' then 'paused' else 'active' end where id=$1 and org_id=$2", [s(f, "id"), c.org.id]);
  revalidatePath(`/app/factories/${s(f, "id")}`);
}

export async function deleteFactory(f: FormData) {
  const c = await writer();
  await q("delete from kz_factories where id=$1 and org_id=$2", [s(f, "id"), c.org.id]);
  redirect("/app/factories");
}

export async function generatePlanAction(f: FormData) {
  const c = await writer();
  const id = s(f, "id");
  let bases;try{bases=planBases(f.get("bases_present")?f.getAll("bases"):undefined);}catch(e){redirect(`/app/factories/${id}?err=${encodeURIComponent((e as Error).message)}`);}
  const r = await buildPlan(c.org.id, id, Math.min(30, Math.max(1, Number(s(f, "days")) || 7)),bases);
  revalidatePath(`/app/factories/${id}`);
  redirect(`/app/factories/${id}${r.ok ? "" : `?err=${encodeURIComponent(r.error)}`}`);
}

export async function setItemStatus(f: FormData) {
  const c = await writer();
  const st = s(f, "status");
  if (!["approved", "rejected", "idea"].includes(st)) return;
  await q("update kz_content_items set status=$3 where id=$1 and org_id=$2", [s(f, "id"), c.org.id, st]);
  revalidatePath("/app", "layout");
}

export async function generateItemAction(f: FormData) {
  const c = await writer();
  const r = await buildItem(c.org.id, s(f, "id"));
  const fid = s(f, "factory");
  revalidatePath("/app", "layout");
  if (!r.ok) redirect(`/app/factories/${fid}?err=${encodeURIComponent(r.error)}`);
}

export async function publishNowAction(f: FormData) {
  const c = await writer();
  const id = s(f, "id"), fid = s(f, "factory");
  const e = await enqueue(c.org.id, id);
  if (e.ok) await processQueue(10, id);
  revalidatePath("/app", "layout");
  if (!e.ok) redirect(`/app/factories/${fid}?err=${encodeURIComponent(e.error)}`);
}

export async function setFactoryChannels(f: FormData) {
  const c = await writer();
  const id = s(f, "id");
  // принимаем только каналы того же бренда и той же организации
  const ids = await q<{ id: string }>(
    `select ch.id from kz_channels ch join kz_factories fa on fa.brand_id=ch.brand_id
      where fa.id=$1 and fa.org_id=$2 and ch.org_id=$2 and ch.id = any($3::uuid[])`, [id, c.org.id, f.getAll("channels").map(String)]);
  await q("update kz_factories set channel_ids=$3, autopublish=$4, approval=$5, brief = brief || jsonb_build_object('images', $6::boolean) where id=$1 and org_id=$2",
    [id, c.org.id, ids.map((x) => x.id), f.get("autopublish") === "on", s(f, "approval") === "auto" ? "auto" : "manual", f.get("images") === "on"]);
  revalidatePath(`/app/factories/${id}`);
}

/** Переключатель «Картинки к материалам» на странице завода: сохраняется сразу. */
export async function setFactoryImages(f: FormData) {
  const c = await writer();
  const id = s(f, "id");
  await q("update kz_factories set brief = brief || jsonb_build_object('images', $3::boolean) where id=$1 and org_id=$2", [id, c.org.id, f.get("images") === "on"]);
  revalidatePath(`/app/factories/${id}`);
}

export async function renameFactoryAction(f: FormData) {
  const c = await writer();
  const id = s(f, "id"), name = s(f, "name").trim().slice(0, 120);
  if (!name) return;
  await q("update kz_factories set name=$3 where id=$1 and org_id=$2", [id, c.org.id, name]);
  revalidatePath(`/app/factories/${id}`); revalidatePath("/app/factories"); revalidatePath("/app", "layout");
}

export async function saveAiRoutes(f: FormData) {
  const c = await requireCtx();
  if (!c.isAdmin) return;
  for (const k of ["default", ...AI_TASKS.map((t) => t.key)] as (AiTask | "default")[]) {
    const m = s(f, `route_${k}`);
    if (m.length > 200 || /\s/.test(m)) continue; // id модели — одна строка без пробелов
    await saveRoute(k, m);
  }
  revalidatePath("/app/settings/ai");
}

export async function saveBody(f: FormData) {
  const c = await writer();
  // у SEO-статей тело — HTML для сайта: чистим при каждом сохранении
  const it = await one<{ kind: string }>("select kind from kz_content_items where id=$1 and org_id=$2", [s(f, "id"), c.org.id]);
  await q("update kz_content_items set body=$3 where id=$1 and org_id=$2", [s(f, "id"), c.org.id, ["seo", "email", "guide"].includes(it?.kind ?? "") ? cleanHtml(String(f.get("body") ?? "")) : s(f, "body")]);
  revalidatePath("/app", "layout");
}

// ---------- channels ----------
function channelCred(f: FormData): { kind: string; cred: Record<string, string> } {
  const kind = s(f, "kind");
  const cred: Record<string, string> = { token: s(f, "token"), target: s(f, "target") };
  if (s(f, "account")) cred.account = s(f, "account");
  if (kind === "vk" && s(f, "photoToken")) cred.photoToken = s(f, "photoToken");
  if (kind === "wordpress") {
    cred.token = `${s(f, "wp_user")}:${s(f, "token").replace(/\s+/g, " ")}`;
    cred.status = s(f, "wp_status") === "publish" ? "publish" : "draft";
  }
  return { kind, cred };
}

/** Проверка введённых данных без сохранения: токен рабочий, бот — админ канала, сообщество существует. */
export async function checkChannelAction(f: FormData): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  await manager();
  const { kind, cred } = channelCred(f);
  const prov = providerFor(kind);
  if (!prov) return { ok: false, error: "Этот тип канала пока не поддерживается" };
  if (kind === "wordpress" && !s(f, "wp_user")) return { ok: false, error: "Укажите логин WordPress" };
  if (!cred.target && kind !== "wordpress") return { ok: false, error: "Укажите канал (адрес или id)" };
  try { return { ok: true, name: await prov.verify(cred) }; } catch (e) { return { ok: false, error: (e as Error).message.slice(0, 300) }; }
}

/** Повторная проверка уже подключённого канала: не отозван ли токен, не убрали ли бота из администраторов. */
export async function checkSavedChannelAction(id: string): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  const c = await manager();
  const r = await one<{ kind: string; credentials: unknown }>("select kind,credentials from kz_channels where id=$1 and org_id=$2", [String(id), c.org.id]);
  if (!r) return { ok: false, error: "Канал не найден" };
  const prov = providerFor(r.kind);
  if (!prov) return { ok: false, error: "Тип канала не поддерживается" };
  try { return { ok: true, name: await prov.verify(r.kind === "vk" ? await vkChannelCredentials(c.org.id, String(id), r.credentials) : await socialChannelCredentials(c.org.id, String(id), r.kind, r.credentials)) }; } catch (e) { return { ok: false, error: (e as Error).message.slice(0, 300) }; }
}

export async function saveChannel(_: unknown, f: FormData) {
  const c = await manager();
  if (!(await one("select 1 from kz_brands where id=$1 and org_id=$2", [s(f, "brand_id"), c.org.id]))) return { error: "Выберите бренд" };
  const { kind, cred } = channelCred(f);
  const prov = providerFor(kind);
  if (!prov) return { error: "Этот тип канала пока не поддерживается" };
  if (kind === "wordpress" && !s(f, "wp_user")) return { error: "Укажите логин WordPress" };
  // Проверяем до сохранения: токен рабочий, бот — админ, сообщество существует.
  let name: string;
  try { name = await prov.verify(cred); } catch (e) { return { error: (e as Error).message }; }
  const ch = await one<{ id: string }>("insert into kz_channels(org_id,brand_id,kind,title,credentials) values($1,$2,$3,$4,$5) returning id", [c.org.id, s(f, "brand_id"), kind, s(f, "title") || name, JSON.stringify(seal(cred))]);
  // канал создан из настроек завода: сразу включаем его в публикацию этого завода (только если завод того же бренда)
  if (ch && /^[0-9a-f-]{36}$/.test(s(f, "factory"))) {
    await q("update kz_factories set channel_ids = array_append(channel_ids, $3::uuid) where id=$1 and org_id=$2 and brand_id=$4 and not ($3::uuid = any(channel_ids))", [s(f, "factory"), c.org.id, ch.id, s(f, "brand_id")]);
  }
  revalidatePath("/app", "layout");
  const ret = s(f, "ret");
  redirect(/^\/app\/[A-Za-z0-9/_?=&-]*$/.test(ret) ? ret : "/app/channels");
}
/** Подсказка для подключения MAX: каналы и чаты, о которых боту приходили события. Токен вводится в форме, в базе не сохраняется. */
export async function discoverMaxAction(token: string): Promise<{ ok: true; chats: { id: string; title: string; channel: boolean }[] } | { ok: false; error: string }> {
  await manager();
  const t = String(token ?? "").trim();
  if (t.length < 10) return { ok: false, error: "Сначала вставьте токен бота" };
  try {
    const { discoverChats } = await import("./publishing/max");
    const chats = await discoverChats(t);
    return chats.length ? { ok: true, chats } : { ok: false, error: "Событий пока нет. Добавьте бота в канал администратором и опубликуйте в канале любой пост, затем нажмите снова." };
  } catch (e) { return { ok: false, error: (e as Error).message.slice(0, 160) }; }
}

export async function saveSignatureAction(f: FormData) {
  const c = await writer();
  await q("update kz_channels set signature=$3 where id=$1 and org_id=$2", [s(f, "id"), c.org.id, String(f.get("signature") ?? "").replace(/\r/g, "").trim().slice(0, 500)]);
  revalidatePath("/app", "layout");
}

export async function deleteChannel(f: FormData) {
  const c = await manager();
  await q("update kz_channels set status='disabled' where id=$1 and org_id=$2", [s(f, "id"), c.org.id]);
  await q("update kz_factories set channel_ids=array_remove(channel_ids,$1::uuid) where org_id=$2",[s(f,"id"),c.org.id]);
  await q("update kz_publications set status='failed',error='Канал отключён' where channel_id=$1 and org_id=$2 and status='queued'",[s(f,"id"),c.org.id]);
  revalidatePath("/app", "layout");
}

// ---------- billing ----------
export async function setPlan(f: FormData) {
  const c = await requireCtx();
  if (c.org.role !== "owner") return;
  const p = s(f, "plan");
  if (!(p in PLANS)) return;
  // Платёжного шлюза ещё нет: без флага смена тарифа закрыта, иначе любой владелец взял бы «Агентство» бесплатно.
  if (process.env.ALLOW_FREE_PLAN_SWITCH !== "1") return;
  if (p !== "free") return;
  await q("update kz_orgs set plan=$2,plan_terms=null,plan_until=null where id=$1", [c.org.id, p]);
  revalidatePath("/app", "layout");
}

export async function updateSeoMetaAction(f: FormData) {
  const c = await writer();
  const id = s(f, "id"), fid = s(f, "factory");
  const title = s(f, "title").slice(0, 90), description = s(f, "description").slice(0, 200), slug = slugify(s(f, "slug") || title);
  if (title.length < 3) redirect(`/app/factories/${fid}?err=${encodeURIComponent("Укажите Title")}`);
  await q(`update kz_content_items set meta = jsonb_set(meta,'{seo}', coalesce(meta->'seo','{}'::jsonb) || jsonb_build_object('title',$3::text,'description',$4::text,'slug',$5::text)) where id=$1 and org_id=$2 and kind='seo'`,
    [id, c.org.id, title, description, slug]);
  revalidatePath("/app", "layout");
  redirect(`/app/factories/${fid}?view=list&open=${id}#i-${id}`);
}

// ---------- сброс пароля ----------
async function siteOrigin() {
  const fixed = process.env.APP_URL?.trim().replace(/\/+$/, "");
  if (fixed) return fixed;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  return `${h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https")}://${host}`;
}

export async function forgotAction(_: unknown, f: FormData) {
  let r;
  try { r = await requestReset(s(f, "email"), await clientIp(), await siteOrigin()); }
  catch (e) { console.error("[forgot]", e); return { error: diagnose(e) }; }
  // ответ одинаковый, есть такой email или нет
  return r.ok ? { ok: "Если такой email зарегистрирован, мы отправили письмо со ссылкой. Она действует 60 минут. Проверьте и папку «Спам»." } : { error: r.error };
}

export async function resetAction(_: unknown, f: FormData) {
  let r;
  try { r = await performReset(s(f, "token"), String(f.get("password") ?? ""), String(f.get("confirm") ?? "")); }
  catch (e) { console.error("[reset]", e); return { error: diagnose(e) }; }
  if (!r.ok) return { error: r.error };
  redirect("/login?reset=1");
}


export async function deleteBrandAction(_: unknown, f: FormData) {
  const c = await manager();
  const id = s(f, "id");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { error: "Бренд не найден" };
  if (s(f, "confirm_delete") !== "yes") return { error: "Подтвердите удаление бренда и связанных данных" };
  const error = await tx(async run => {
    const [brand] = await run("select id from kz_brands where id=$1 and org_id=$2 for update", [id, c.org.id]);
    if (!brand) return "Бренд не найден";
    await run("delete from kz_bank where brand_id=$1 and org_id=$2", [id, c.org.id]);
    await run("delete from kz_external_posts where brand_id=$1 and org_id=$2", [id, c.org.id]);
    await run("delete from kz_creator_presets where brand_id=$1 and org_id=$2", [id, c.org.id]);
    await run("delete from kz_brands where id=$1 and org_id=$2", [id, c.org.id]);
    return null;
  });
  if (error) return { error };
  revalidatePath("/app", "layout");
  redirect("/app/brands");
}

export async function renameBrandAction(f: FormData) {
  const c = await writer();
  const id = s(f, "id"), name = s(f, "name").slice(0, 120);
  if (!name || !/^[0-9a-f-]{36}$/i.test(id)) return;
  await q("update kz_brands set name=$3 where id=$1 and org_id=$2", [id, c.org.id, name]);
  revalidatePath("/app", "layout");
}

export async function saveVkPhotoTokenAction(id: string, photoToken: string): Promise<{ ok: boolean; error?: string }> {
  const c = await manager();
  const row = await one<{ credentials: unknown }>("select credentials from kz_channels where id=$1 and org_id=$2 and kind='vk'", [id, c.org.id]);
  if (!row) return { ok: false, error: "Канал не найден" };
  const credentials = { ...open(row.credentials), photoToken: photoToken.trim() };
  if (!credentials.photoToken || credentials.photoToken.length > 4096) return { ok: false, error: "Укажите ключ пользователя VK" };
  try { await providerFor("vk")!.verify(credentials); } catch (e) { return { ok: false, error: (e as Error).message.slice(0, 300) }; }
  await q("update kz_channels set credentials=$3 where id=$1 and org_id=$2 and kind='vk'", [id, c.org.id, JSON.stringify(seal(credentials))]);
  revalidatePath("/app", "layout");
  return { ok: true };
}
