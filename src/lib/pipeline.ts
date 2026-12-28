import {crossText,type CrossSettingsType} from './crossposting/model';
import {reviewDraft} from "./editorial/review";
import {chatRaw} from "./ai";
import {observeMaterialImages} from "./editorial/media";
import {materialEditorial} from "./editorial/context";
import {newEditorialScope,withEditorial,editorialScope} from "./editorial/runtime";
import {recordEditorial} from "./editorial/store";
import { reviewPublication } from "./publication-review";
import { recoverGenerations } from "./generation-recovery";
import { socialChannelCredentials } from "./social-channel-credentials";
import {planBases,type PlanBase} from "./plan-bases";
import {loadPlanEvidence,evidenceSource} from "./plan-evidence";
import {ensureMaterialSource,attachSourceImage,readSourceDocument} from "./material-source";
import {sourcePrompt,snapshotSource,type SourceDocument} from "./source-context";
import { vkPublishingCredentials } from "./vk-channel-token";
import { IMAGE_KINDS } from "./item-images";
import { imageModels } from "./creator/models";
import { planCarousel, slidePrompt } from "./creator/plan";
import { composePhotoSlide } from "./carousel/photo";
import { requireFeature } from "./plan-catalog";
import { pubImageUrl, publicizeImages } from "./pub-image";
import { pollText, hasOptions, type PollMeta } from "./poll-format";
import { kbBlock } from "./kb/use";
import { cleanProfile, cleanStyle } from "./kb/types";
import { one, q, tx } from "./db";
import { withCreatorTextModel, effectiveModel, aiReady, brandBlock, chat, extractArray, genInfographic, genPlan, genPoll, genPost, type BrandCtx } from "./ai";
import { PRICES, InsufficientFunds, charge, ensurePrices, refund } from "./wallet";
import { open } from "./crypto";
import { providerFor, PublishError, SITE_CHANNELS, ARTICLE_ONLY } from "./publishing";
import { pollDue } from "./monitor/service";
import { allocateDates } from "./plan";
import { cleanAngles, htmlTitle, htmlToText, MAX_SOURCE, MIN_SOURCE } from "./repurpose";
import { safeFetchText } from "./safefetch";
import { collectComments, collectMembers, collectStats } from "./engage";
import { collectCompetitors } from "./competitors";
import { collectExternal } from "./external-posts";
import { runFlows } from "./flows/run";
import { genSeoArticle } from "./seo";
import { learnings } from "./engage";
import { prepareLinks } from "./links";
import { textForChannel } from "./growth-lite";
import { strategyOf } from "./strategy";
import { genEmail, genGuide } from "./docs";
import { cleanSettings, type ContentSettings } from "./postsettings";
import { STYLES } from "./studio-catalog";
import { carouselAssets, prepCover, renderForItem, renderInfographicForItem, slideHeight } from "./carousel/service";
import { dropAsset, snapshot } from "./versions";
import { itemLink, notify } from "./notify";
import { runNotifyJobs } from "./notify-jobs";
import { cleanKit, buildImagePrompt, finalizeImage, generateImage, SIZES, rawCopy, type LogoPos } from "./images";
import { loadAsset, processImage, saveAsset, ORG_QUOTA_BYTES } from "./assets";

export interface FactoryRow {
  id: string; org_id: string; brand_id: string; name: string; niche: string; product: string; formats: string[];
  description: string; audience: string; tone: string; rules: { forbidden?: string[]; notes?: string[] }; brand_name: string;
  brief: { images?: boolean }; kit: unknown; kb_profile?: unknown; kb_style?: unknown;
}

export async function loadFactory(orgId: string, id: string): Promise<FactoryRow | null> {
  return one<FactoryRow>(
    `select f.id,f.org_id,f.brand_id,f.name,f.niche,f.product,f.formats,b.description,b.audience,b.tone,b.rules,b.name brand_name,f.brief,b.kit,k.profile kb_profile,(coalesce(k.style,'{}'::jsonb)||coalesce(k.style_manual,'{}'::jsonb)) kb_style
       from kz_factories f join kz_brands b on b.id=f.brand_id left join kz_brand_kb k on k.brand_id=b.id and k.org_id=f.org_id where b.org_id=f.org_id and f.id=$1 and f.org_id=$2`, [id, orgId]);
}
/** Бренд для подсказки модели; с базой знаний (профиль и стиль), отобранной под тему. */
export const brandOf = (r: FactoryRow, topic = ""): BrandCtx => ({ name: r.brand_name, description: r.description, audience: r.audience, tone: r.tone, forbidden: r.rules?.forbidden ?? [], notes: r.rules?.notes ?? [], kb: r.kb_profile || r.kb_style ? kbBlock(cleanProfile(r.kb_profile), cleanStyle(r.kb_style), topic) : undefined });

/** Выбор клиента в панели создания: другая аудитория, манера письма, референс подачи. Подменяем в загруженном бренде: дальше все генераторы берут их как обычно. */
export function applyCreateOverrides(fac: FactoryRow, meta: { audience?: string; voice?: string; requirements?: string; refText?: string } | null | undefined) {
  if (!meta) return;
  if (meta.audience) fac.audience = String(meta.audience).slice(0, 400);
  const v = meta.voice && STYLES[meta.voice];
  const extra = [meta.requirements ? `обязательные требования к материалу: ${String(meta.requirements).slice(0, 600)}` : "", v && v.hint ? `манера «${v.label}»: ${v.hint}` : "", meta.refText ? `референс подачи (структуру и манеру перенимай, факты и слова не копируй): ${String(meta.refText).slice(0, 900)}` : ""].filter(Boolean);
  if (extra.length) fac.tone = `${fac.tone}; ${extra.join("; ")}`;
}

/** Цена материала. У карусели к базе добавляется обложка нейросетью, если она включена в настройках завода. */
export const priceOf = (kind: string, brief?: unknown) =>
  kind === "carousel" ? PRICES.carousel + Math.max(3, cleanSettings(brief).slides) * PRICES.image : kind === "article" ? PRICES.article : kind === "reels" ? PRICES.reels : kind === "seo" ? PRICES.seo : kind === "infographic" ? PRICES.infographic : kind === "email" ? PRICES.email : kind === "guide" ? PRICES.guide : PRICES.post;

export type Result = { ok: true } | { ok: false; error: string };

/** План: списание → генерация → при ошибке возврат. */
export async function buildPlan(orgId: string, factoryId: string, days: number, requestedBases?:PlanBase[]): Promise<Result> {
  if(!Number.isInteger(days)||days<1||days>30)return {ok:false,error:"Выберите период от 1 до 30 дней"};
  const fac = await loadFactory(orgId, factoryId);
  if (!fac) return { ok: false, error: "Завод не найден" };
  if (!aiReady()) return { ok: false, error: "AI Gateway не настроен (SELFHOSTED_LLM_URL)" };
  let bases:PlanBase[], evidence:Awaited<ReturnType<typeof loadPlanEvidence>>;
  try { bases=planBases(requestedBases); evidence=await loadPlanEvidence(orgId,factoryId,fac.brand_id,bases); }
  catch(e){return {ok:false,error:`Не удалось подготовить источники: ${(e as Error).message}`};}
  if(!bases.includes("topic")&&!evidence.length)return {ok:false,error:"Нет доступных новостей или трендов для этого завода. Обновите мониторинг, создайте подборку трендов или включите тематику компании. Токены не списаны."};
  const cost = PRICES.plan_day * days;
  try { await charge(orgId, cost, `Контент-план на ${days} дн.`, factoryId, await effectiveModel("plan")); }
  catch (e) { if (e instanceof InsufficientFunds) return { ok: false, error: "Недостаточно токенов" }; throw e; }
  try {
    const used = (await q<{ topic: string }>("select topic from kz_content_items where factory_id=$1 order by created_at desc limit 80", [factoryId])).map((x) => x.topic);
    const offset = Number((await one<{ n: string }>("select count(*) n from kz_content_items where factory_id=$1", [factoryId]))!.n);
    const ideas = await genPlan(brandOf(fac), fac.product, fac.niche, fac.formats, days, used, await settingsFor(orgId, fac), offset, {entries:evidence,topical:bases.includes("topic")});
    // продолжаем с дня после последнего запланированного и только в дни публикации завода
    const dates = await allocateDates(factoryId, ideas.length);
    await tx(async (run) => {
      for (let i = 0; i < ideas.length; i++) {
        const source=evidenceSource(ideas[i].sourceIds??[],evidence);
        await run("insert into kz_content_items(org_id,factory_id,brand_id,kind,topic,hook,planned_for,meta) values($1,$2,$3,$4,$5,$6,$7,$8)",
          [orgId, factoryId, fac.brand_id, ideas[i].kind, ideas[i].topic, ideas[i].hook, dates[i], JSON.stringify({ planBases:bases, ...(source?{source}:{}), ...(ideas[i].type ? { postType: ideas[i].type } : {}), ...(ideas[i].rubric ? { rubric: ideas[i].rubric } : {}) })]);
      }
    });
    if(ideas.length<days)await refund(orgId,(days-ideas.length)*PRICES.plan_day,"Неиспользованные дни контент-плана",factoryId);
    return { ok: true };
  } catch (e) {
    await refund(orgId, cost, "ошибка генерации плана", factoryId);
    return { ok: false, error: `Генерация не удалась, токены возвращены: ${(e as Error).message}` };
  }
}

/** Настройки завода + выводы из статистики прошлых публикаций бренда (если самообучение включено и данных достаточно). Сбой сбора не мешает генерации. */
export async function settingsFor(orgId: string, fac: { brand_id: string; brief: unknown }, rubric?: string): Promise<ContentSettings> {
  const st = cleanSettings(fac.brief);
  if (st.learn) { try { st.learnings = await learnings(orgId, fac.brand_id); } catch { /* без выводов */ } }
  st.strategy = strategyOf(fac.brief);
  const rb = rubric ? st.strategy?.rubrics.find((r) => r.name === rubric) : undefined;
  if (rb) st.rubricNote = `Рубрика: «${rb.name}» — ${rb.desc}. Материал должен соответствовать этой рубрике.`;
  return st;
}

/**
 * Контент из одного источника: статья по ссылке или вставленный текст → несколько идей с разными углами подачи.
 * Каждая идея хранит источник (meta.source), поэтому посты и карусели потом пишутся по фактам оттуда. Платим как за идеи (PRICES.idea за штуку),
 * сами материалы оплачиваются при генерации, как обычно. Любой сбой после списания — полный возврат.
 */
export async function repurposeSource(orgId: string, factoryId: string, o: { url?: string; text?: string; count: number; kinds?: string[] }): Promise<Result & { added?: number }> {
  const fac = await loadFactory(orgId, factoryId);
  if (!fac) return { ok: false, error: "Завод не найден" };
  if (!aiReady()) return { ok: false, error: "AI Gateway не настроен (SELFHOSTED_LLM_URL)" };
  const count = Math.min(10, Math.max(3, Math.round(o.count) || 5));
  const allowed = ["post", "carousel", "story", "article"];
  const kinds = (o.kinds?.length ? o.kinds : fac.formats).filter((k) => allowed.includes(k));
  if (!kinds.length) return { ok: false, error: "У завода нет форматов для постов или каруселей. Включите «Пост» или «Карусель» в настройках завода." };

  let title = "", text = (o.text ?? "").replace(/\r/g, "").trim(), url = (o.url ?? "").trim();
  let media:SourceDocument['media']=[];
  if (url) {
    try {
      const document=await readSourceDocument({title:'Материал по ссылке',url});
      if(document.status!=='full')throw Error('Полный текст источника недоступен');
      title=document.title;text=document.body;url=document.url;media=document.media;
    } catch (e) { return { ok: false, error: `Не удалось открыть страницу: ${(e as Error).message}` }; }
  }
  if (text.length < MIN_SOURCE) return { ok: false, error: url ? "На странице слишком мало текста. Вставьте текст статьи вручную." : `Текст слишком короткий: нужно хотя бы ${MIN_SOURCE} знаков` };
  if(text.length>1500000)return{ok:false,error:"Источник больше 1,5 млн знаков. Разделите документ на материалы; текст не был обрезан и токены не списаны."};
  if (!title) title = text.split("\n").find((l) => l.trim().length > 8)?.trim().slice(0, 120) ?? "Исходный материал";

  const cost = PRICES.idea * count;
  try { await charge(orgId, cost, `Контент из источника (${count} идей)`, factoryId, await effectiveModel("idea")); }
  catch (e) { if (e instanceof InsufficientFunds) return { ok: false, error: "Недостаточно токенов" }; throw e; }
  try {
    const st = await settingsFor(orgId, fac), types = st.postTypes;
    const used = (await q<{ topic: string }>("select topic from kz_content_items where factory_id=$1 order by created_at desc limit 40", [factoryId])).map((x) => x.topic);
    const system = "Ты контент-стратег. Отвечай ТОЛЬКО валидным JSON-массивом, без пояснений и без markdown.";
    const user = `${brandBlock(brandOf(fac, title), fac.product, fac.niche)}\nИсходный материал «${title}»:\n---\n${sourcePrompt({title,url,body:text})}\n---\n` +
      `Разбери его на ровно ${count} разных материалов для соцсетей. У каждого свой угол и своя мысль из исходника (факт, цифра, ошибка, совет, вывод, вопрос), без повторов между материалами. ` +
      `Не придумывай ничего, чего нет в исходнике.\nДопустимые форматы: ${kinds.join(", ")} (карусель — для списков и последовательностей; пост — для одной мысли).\n` +
      (used.length ? `Уже есть в плане, не повторять:\n- ${used.slice(0, 40).join("\n- ")}\n` : "") +
      (types.length > 1 ? `Типы постов: ${types.join(", ")} — распредели и укажи в "type".\n` : "") +
      `Формат ответа: [{"topic":"тема материала","hook":"цепляющая первая строка","kind":"${kinds[0]}","angle":"какую мысль или факт из исходника раскрывает материал, 1–2 предложения"${types.length > 1 ? ',"type":"' + types[0] + '"' : ""}}]`;
    let angles = null as ReturnType<typeof cleanAngles> | null;
    for (let attempt = 0; attempt < 2 && !angles?.length; attempt++) {
      const arr = extractArray(await chat("idea", system, attempt ? user + "\n\nПРЕДЫДУЩИЙ ОТВЕТ БЫЛ НЕВАЛИДНЫМ JSON. Верни только JSON-массив." : user, { maxTokens: 4000, temperature: 0.6, timeoutMs: 55_000 }));
      angles = arr ? cleanAngles(arr, kinds, types, count) : null;
    }
    if (!angles?.length) throw new Error("Модель не вернула идеи");
    const dates = await allocateDates(factoryId, angles.length);
    await tx(async (run) => {
      for (let i = 0; i < angles!.length; i++) {
        const a = angles![i];
        // в источник каждого материала кладём его угол и сам текст: пост пишется по фактам исходника, а не по домыслам модели
        const source = snapshotSource([{title,url,body:text,media,status:"full"}],`Основная мысль этого материала: ${a.angle || a.topic}`);
        await run("insert into kz_content_items(org_id,factory_id,brand_id,kind,topic,hook,planned_for,meta) values($1,$2,$3,$4,$5,$6,$7,$8)",
          [orgId, factoryId, fac.brand_id, a.kind, a.topic, a.hook, dates[i], JSON.stringify({ source, repurposed: true, ...(a.type ? { postType: a.type } : {}) })]);
      }
    });
    // если ответили меньше, чем заказано, возвращаем разницу
    const done = angles.length;
    if (done < count) await refund(orgId, PRICES.idea * (count - done), "из источника получено меньше идей", factoryId);
    return { ok: true, added: done };
  } catch (e) {
    await refund(orgId, cost, "ошибка разбора источника", factoryId);
    return { ok: false, error: `Не получилось, токены возвращены: ${(e as Error).message}` };
  }
}

/** Описания референсов и фото продукта бренда — они попадают в промпт картинки как «видение стиля». */
export async function brandNotes(orgId: string, brandId: string) {
  const rows = await q<{ kind: "reference" | "product"; note: string }>(
    "select kind,note from kz_assets where org_id=$1 and brand_id=$2 and kind in ('reference','product') and note<>'' order by created_at limit 8", [orgId, brandId]);
  return rows.map((n) => ({ kind: n.kind, text: n.note }));
}

/** Материал: атомарный захват (два воркера не спишут деньги дважды) → списание → генерация. */
export async function buildItem(orgId: string, itemId: string, version?: string): Promise<Result> {
  const row = await one<{ model: string | null }>("select meta->>'textModel' model from kz_content_items where id=$1 and org_id=$2", [itemId, orgId]);
  const scope=newEditorialScope("",'create',{orgId,itemId});
  const heartbeat=setInterval(()=>{if(scope.attempt)void q("update kz_content_items set updated_at=now() where id=$1 and org_id=$2 and status='generating' and meta->>'generationAttempt'=$3",[itemId,orgId,scope.attempt]).catch(()=>{});},30000);
  try{return await withEditorial(scope,async()=>{
    const result=await (row?.model ? withCreatorTextModel(row.model, () => buildItemInternal(orgId, itemId, version)) : buildItemInternal(orgId, itemId, version));
    if(result.ok){const current=await one<{brand_id:string;body:string;cost_kop:number}>("select brand_id,body,cost_kop from kz_content_items where id=$1 and org_id=$2 and meta->>'generationAttempt'=$3",[itemId,orgId,scope.attempt]);if(current){
      const final=await one<{meta:Record<string,unknown>;kind:string}>("select meta,kind from kz_content_items where id=$1 and org_id=$2",[itemId,orgId]);
      scope.outputMeta=final?.meta;
      const checked=await reviewDraft((s,u,o)=>row?.model?withCreatorTextModel(row.model,()=>chatRaw('post',s,u,o)):chatRaw('post',s,u,o),JSON.stringify({body:current.body,carousel:final?.meta.carousel,poll:final?.meta.poll,seo:final?.meta.seo,email:final?.meta.email,guide:final?.meta.guide,infographic:final?.meta.infographic}),'Ты проверяешь готовый материал целиком, включая метаданные, вопросы и слайды. Не меняй уже готовые изображения.',`Итоговая проверка формата ${final?.kind}: факты, голос бренда и выполнение задания. Не требуй рекламный призыв, если он не задан.`,scope.context,false);
      const checks=scope.reports.reduce((s,r)=>s+r.checks,0),repairs=scope.reports.reduce((s,r)=>s+r.repairs,0);
      scope.reports=[{...checked.report,status:checked.report.status==='passed'&&repairs>0?'repaired':checked.report.status,checks:checks+checked.report.checks,repairs}];
      await recordEditorial(scope,current.brand_id,'',current.body,current.cost_kop);
    }}
    return result;
  });}finally{clearInterval(heartbeat);}
}
async function buildItemInternal(orgId: string, itemId: string, version?: string): Promise<Result> {
  try { const source=await ensureMaterialSource(orgId,itemId); if(source?.documents?.length&&source.documents.every(d=>d.status!=="full" && d.body.trim().length<120))return {ok:false,error:"Источник временно не отвечает и не предоставил достаточно текста. Мы повторили загрузку автоматически. Повторите создание позже; токены не списаны."}; } catch { return {ok:false,error:"Не удалось восстановить исходный контекст. Повторите загрузку источника."}; }
  const item = await one<{ id: string; previous_status: string; factory_id: string; brand_id: string; kind: string; topic: string; hook: string; meta: { generationAttempt?: string; creator?: boolean; imageOwn?: boolean; fromNews?: boolean; source?: { title: string; body: string; url: string }; postType?: string; rubric?: string; audience?: string; voice?: string; requirements?: string; refText?: string; pollOpts?: { mode?: string; count?: number; multi?: boolean } } }>(
    `with candidate as (
        select id,status from kz_content_items where id=$1 and org_id=$2 and factory_id is not null
        and (status in ('idea','approved','failed') or ($3::timestamptz is not null and status in ('ready','rejected')))
        and ($3::timestamptz is null or updated_at=$3) for update
      )
      update kz_content_items i set status='generating', updated_at=now(), meta=(i.meta-'generationError'-'generationChargeId'-'generationUnits'-'recoveryPending')||jsonb_build_object('generationAttempt',gen_random_uuid()::text,'editorialPending',true)
      from candidate where i.id=candidate.id
      returning i.id,i.factory_id,i.brand_id,i.kind,i.topic,i.hook,i.meta,candidate.status previous_status`, [itemId, orgId, version ?? null]);
  if (!item) return { ok: false, error: "Материал уже обрабатывается или недоступен" };
  if(editorialScope())editorialScope()!.attempt=item.meta.generationAttempt;
  const revert = () => q("update kz_content_items set status=$2,meta=meta-'editorialPending', updated_at=now() where id=$1 and status='generating' and meta->>'generationAttempt'=$3", [item.id, item.previous_status,item.meta.generationAttempt]);
  if (!aiReady()) { await revert(); return { ok: false, error: "AI Gateway не настроен" }; }
  const fac = await loadFactory(orgId, item.factory_id);
  if (!fac || fac.brand_id !== item.brand_id) { await revert(); return { ok: false, error: "Бренд материала не совпадает с брендом завода. Проверьте привязку материала." }; }
  applyCreateOverrides(fac, item.meta);
  await ensurePrices();
  const cost = priceOf(item.kind, fac.brief);
  let imageModel = "", chargeId = "";
  try {
    const textModel = await effectiveModel(["seo", "article", "guide", "email"].includes(item.kind) ? "article" : item.kind === "carousel" ? "carousel" : item.kind === "reels" ? "reels" : "post");
    if (item.kind === "carousel") {
      imageModel = await effectiveModel("image") || (await imageModels())[0]?.id || "";
      if (!imageModel) throw new Error("Выберите модель изображений в разделе «Настройки ИИ».");
    }
    const receipt = await charge(orgId, cost, `Генерация: ${item.topic.slice(0, 60)}`, item.id, imageModel ? [textModel, imageModel] : textModel, { itemId: item.id, attempt: item.meta.generationAttempt! });
    chargeId = receipt.id;
  } catch (e) {
    await revert();
    return { ok: false, error: e instanceof InsufficientFunds ? "Недостаточно токенов" : (e as Error).message };
  }
  const persist = async (sql: string, args: unknown[]) => {
    const rows = await q(sql.replace("where id=$1", `where id=$1 and meta->>'generationAttempt'=$${args.length+1} and status in ('generating','ready')`) + " returning id", [...args,item.meta.generationAttempt]);
    if (!rows.length) throw new Error("Попытка создания прервана. Устаревший результат не сохранён.");
  };
  try {
    await observeMaterialImages(orgId,itemId);
    const editorial=await materialEditorial(orgId,itemId,'create');if(editorialScope()){editorialScope()!.context=editorial.context;editorialScope()!.parts=editorial.parts;}
    if (item.kind === "seo") {
      // тема идеи — поисковый запрос, хук — угол статьи; тело — готовый HTML, SEO-поля — в meta.seo
      const art = await genSeoArticle(brandOf(fac, item.topic), fac.product, fac.niche, item.topic, item.hook, item.meta?.source);
      await persist("update kz_content_items set body=$2,meta = (meta-'client') || jsonb_build_object('seo',$3::jsonb),status='ready',updated_at=now() where id=$1", [item.id, art.html, JSON.stringify(art.meta)]);
    } else if (item.kind === "carousel") {
      const st = await settingsFor(orgId, fac, item.meta?.rubric);
      const kit = cleanKit(fac.kit);
      const source = item.meta?.source;
      const plan = await planCarousel({
        brand: brandOf(fac, item.topic), product: fac.product, niche: fac.niche,
        prompt: [item.topic, item.hook].filter(Boolean).join("\n"),
        source: source ? { url: source.url, text: sourcePrompt(source) } : null, context:source,
        n: st.slides, postType: item.meta?.postType, voice: item.meta?.voice,
        style: kit.styleNotes, structure: item.meta?.requirements,
      });
      if (plan.slides.length !== st.slides) throw new Error("Модель вернула другое количество слайдов. Повторите генерацию.");
      const logoRow = await one<{ id: string }>("select id from kz_assets where org_id=$1 and brand_id=$2 and kind='logo'", [orgId, fac.brand_id]);
      const logo = logoRow ? await loadAsset(orgId, logoRow.id) : null;
      const format = st.carouselFormat;
      const rendered = await Promise.allSettled(plan.slides.map(async (slide, index) => {
        const visual = `Slide ${index + 1}: ${slide.visual}. Illustrate specifically: ${slide.title}`;
        const prompt = slidePrompt({
          style: plan.style, visual, title: slide.title, body: slide.body, aspect: format, textInImage: false,
          palette: kit.colors?.map(color => color.hex).join(", "), must: kit.imageMust, never: kit.imageNever,
        });
        const raw = await generateImage(prompt, format, { model: imageModel });
        const background = await rawCopy(raw);
        const final = await composePhotoSlide({ bg: raw, title: slide.title, body: slide.body, index, total: plan.slides.length, brandName: fac.brand_name, format, width: 1080, kit, logo, overlay: true });
        return { background, final };
      }));
      const photos = rendered.map(result => {
        if (result.status === "rejected") throw result.reason;
        return result.value;
      });
      const carousel = {
        slides: plan.slides.map(({ title, body }) => ({ title, body })), style: "photo", custom: [], design: { format },
        photo: { visuals: plan.slides.map(slide => slide.visual), style: plan.style, settings: { model: imageModel, quality: "1k", format, n: plan.slides.length, logo: !!logo, logoPos: kit.logoPos, textInImage: false, style: plan.style } },
      };
      await tx(async run => {
        await run("select id from kz_orgs where id=$1 for update", [orgId]);
        const active = await run("select id from kz_content_items where id=$1 and org_id=$2 and status='generating' and meta->>'generationAttempt'=$3 for update",[item.id,orgId,item.meta.generationAttempt]);
        if (!active.length) throw new Error("Эта попытка создания завершена; устаревший результат не сохранён.");
        const [usage] = await run<{ size: string }>("select coalesce(sum(size),0) size from kz_assets where org_id=$1 and not (item_id is not distinct from $2 and (position>=0 or position<=-10))", [orgId, item.id]);
        if (Number(usage.size) + photos.reduce((sum, p) => sum + p.final.data.length + p.background.data.length, 0) > ORG_QUOTA_BYTES) throw new Error("Достигнут лимит хранилища. Освободите место для слайдов.");
        await run("delete from kz_assets where org_id=$1 and item_id=$2 and (position>=0 or position<=-10)", [orgId, item.id]);
        for (const [index, photo] of photos.entries()) {
          for (const [position, asset] of [[index, photo.final], [-10-index, photo.background]] as const) {
            await run("insert into kz_assets(org_id,brand_id,kind,name,mime,width,height,size,data,item_id,position) values($1,$2,'generated',$3,$4,$5,$6,$7,$8,$9,$10)", [orgId, fac.brand_id, `slide-${index+1}.jpg`, asset.mime, asset.width, asset.height, asset.data.length, asset.data, item.id, position]);
          }
        }
        await run("update kz_content_items set body=$2,meta=(meta-'client'-'imageError') || jsonb_build_object('carousel',$3::jsonb),status='ready',cost_kop=$4,updated_at=now() where id=$1", [item.id, plan.caption, JSON.stringify(carousel), cost]);
      });
      return { ok: true };
    } else if (item.kind === "poll") {
      const po = item.meta?.pollOpts ?? { mode: "options", count: 4, multi: false };
      const poll = await genPoll(brandOf(fac, item.topic), fac.product, fac.niche, item.topic, item.hook, await settingsFor(orgId, fac, item.meta?.rubric), item.meta?.source, po);
      await persist("update kz_content_items set body=$2,meta=(meta-'client') || jsonb_build_object('poll',$3::jsonb),status='ready',updated_at=now() where id=$1", [item.id, poll.caption, JSON.stringify({ question: poll.question, options: poll.options, mode: po.mode === "open" ? "open" : "options", multi: !!po.multi })]);
    } else if (item.kind === "email") {
      const em = await genEmail(brandOf(fac, item.topic), fac.product, fac.niche, item.topic, item.hook, await settingsFor(orgId, fac, item.meta?.rubric), item.meta?.source);
      await persist("update kz_content_items set body=$2,meta=(meta-'client') || jsonb_build_object('email',$3::jsonb),status='ready',updated_at=now() where id=$1", [item.id, em.html, JSON.stringify(em.meta)]);
    } else if (item.kind === "guide") {
      const g = await genGuide(brandOf(fac, item.topic), fac.product, fac.niche, item.topic, item.hook, item.meta?.source);
      await persist("update kz_content_items set body=$2,meta=(meta-'client') || jsonb_build_object('guide',$3::jsonb),status='ready',updated_at=now() where id=$1", [item.id, g.html, JSON.stringify(g.meta)]);
    } else if (item.kind === "infographic") {
      const st = await settingsFor(orgId, fac, item.meta?.rubric);
      const g = await genInfographic(brandOf(fac, item.topic), fac.product, fac.niche, item.topic, item.hook, st, item.meta?.source);
      await renderInfographicForItem(orgId, item.id, { title: g.title, subtitle: g.subtitle, layout: g.layout, blocks: g.blocks }, st.carouselStyle);
      await persist("update kz_content_items set body=$2,meta=meta-'client',status='ready',updated_at=now() where id=$1", [item.id, g.caption]);
    } else {
      const body = await genPost(brandOf(fac, item.topic), fac.product, fac.niche, item.topic, item.hook, item.kind, item.meta?.source, await settingsFor(orgId, fac, item.meta?.rubric), item.meta?.postType);
      await persist("update kz_content_items set body=$2,meta=meta-'client',status='ready',updated_at=now() where id=$1", [item.id, body]);
    }
    await persist("update kz_content_items set cost_kop=$2 where id=$1", [item.id, cost]);
  } catch (e) {
    await refund(orgId, cost, "ошибка генерации материала", item.id, chargeId);
    const error = (e as Error).message;
    await q("update kz_content_items set status=$3,cost_kop=case when $3='ready' then cost_kop else 0 end,meta=(meta-'generationPending'-'editorialPending') || jsonb_build_object('generationError',$2::text),updated_at=now() where id=$1 and meta->>'generationAttempt'=$4", [item.id, error.slice(0, 400), item.previous_status === 'ready' ? 'ready' : 'failed',item.meta.generationAttempt]);
    return { ok: false, error };
  }
  await attachSourceImage(orgId,item.id,item.meta?.source);
  const currentImage=await one<{owned:boolean}>("select coalesce((meta->>'imageOwn')::boolean,false) owned from kz_content_items where id=$1 and org_id=$2",[item.id,orgId]);
  if ((item.meta?.creator || item.meta?.fromNews || fac.brief?.images !== false) && !item.meta?.imageOwn && !currentImage?.owned && IMAGE_KINDS.includes(item.kind)) {
    const image = await buildImage(orgId, item.id).catch(error => ({ ok: false as const, error: (error as Error).message }));
    if (!image.ok) await q("update kz_content_items set meta=meta || jsonb_build_object('imageError',$2::text) where id=$1", [item.id, image.error.slice(0, 400)]);
  }
  await q("update kz_content_items set meta=meta-'generationPending' where id=$1 and org_id=$2", [item.id, orgId]);
  return { ok: true };
}

/** Обложка карусели: «ai» — новый фон нейросетью (платно, при сбое возврат), «none» — убрать фон и вернуться к цветной обложке. */
export async function setCarouselCover(orgId: string, itemId: string, mode: "ai" | "none"): Promise<Result> {
  const it = await one<{ brand_id: string; status: string; meta: { carousel?: { slides: { title: string; body: string }[]; style: "brand" | "light" | "dark" } } }>(
    "select brand_id,status,meta from kz_content_items where id=$1 and org_id=$2 and kind='carousel'", [itemId, orgId]);
  if (!it?.meta?.carousel) return { ok: false, error: "Карусель не найдена" };
  if (!["idea", "approved", "ready", "failed"].includes(it.status)) return { ok: false, error: "Эту карусель сейчас нельзя изменить" };
  const { slides, style } = it.meta.carousel;
  if (mode === "none") { await renderForItem(orgId, itemId, slides, style, null); return { ok: true }; }
  if (!aiReady()) return { ok: false, error: "AI Gateway не настроен (SELFHOSTED_LLM_URL)" };
  const brand = await one<{ name: string; kit: unknown; brief: unknown }>(
    "select b.name,b.kit,f.brief from kz_brands b left join kz_factories f on f.id=(select factory_id from kz_content_items where id=$3) where b.id=$1 and b.org_id=$2", [it.brand_id, orgId, itemId]);
  if (!brand) return { ok: false, error: "Бренд не найден" };
  const st = cleanSettings(brand.brief), cost = PRICES.image;
  try { await charge(orgId, cost, "Обложка карусели", itemId, await effectiveModel("image")); }
  catch (e) { if (e instanceof InsufficientFunds) return { ok: false, error: "Недостаточно токенов" }; throw e; }
  try {
    const prompt = await buildImagePrompt({ brandName: brand.name, kit: cleanKit(brand.kit), topic: slides[0].title, hook: slides[0].body, body: "", notes: await brandNotes(orgId, it.brand_id) });
    const cover = await prepCover(await generateImage(prompt, st.carouselFormat === "portrait" ? "portrait" : "square"), slideHeight(st.carouselFormat));
    await renderForItem(orgId, itemId, slides, style, cover);
    return { ok: true };
  } catch (e) { await refund(orgId, cost, "ошибка обложки карусели", itemId); return { ok: false, error: `Обложка не создана, токены возвращены: ${(e as Error).message}` }; }
}

/**
 * Картинка к материалу. Захват через meta.imageBusy защищает от двойного клика и параллельного воркера: без него
 * списалось бы дважды. Любой сбой после списания — возврат денег.
 */
export async function buildImage(orgId: string, itemId: string, customPrompt?: string, over: { aspect?: "square" | "portrait" | "landscape"; logoPos?: LogoPos; style?: string; model?: string } = {}): Promise<Result> {
  const it = await one<{ id: string; brand_id: string; topic: string; hook: string; body: string; image_id: string | null; kind: string }>(
    `update kz_content_items set meta = meta || jsonb_build_object('imageBusy', extract(epoch from now())::bigint), updated_at=now()
      where id=$1 and org_id=$2 and ((meta->>'imageBusy') is null or (meta->>'imageBusy')::bigint < extract(epoch from now())::bigint - 300)
      returning id,brand_id,topic,hook,body,image_id,kind`, [itemId, orgId]);
  if (!it) return { ok: false, error: "Картинка уже создаётся или материал недоступен" };
  const release = () => q("update kz_content_items set meta = meta - 'imageBusy' where id=$1", [it.id]);
  if (it.image_id) await snapshot(orgId, itemId, "до новой картинки");
  const brand = await one<{ name: string; kit: unknown }>("select name,kit from kz_brands where id=$1 and org_id=$2", [it.brand_id, orgId]);
  if (!brand) { await release(); return { ok: false, error: "Бренд не найден" }; }
  const cost = PRICES.image;
  let model = "";
  try {
    const models = await imageModels();
    if (over.model && !models.some(option => option.id === over.model)) throw new Error("Выбранная модель изображений недоступна.");
    model = over.model || await effectiveModel("image") || models[0]?.id || "";
    if (!model) throw new Error("Выберите модель изображений в разделе «Настройки ИИ».");
    await charge(orgId, cost, `Картинка: ${it.topic.slice(0, 50)}`, it.id, model);
  } catch (e) {
    await release();
    return { ok: false, error: e instanceof InsufficientFunds ? "Недостаточно токенов" : (e as Error).message };
  }
  try {
    const kit = { ...cleanKit(brand.kit), ...(over.style ? { style: over.style } : {}), ...(over.aspect ? { aspect: over.aspect } : {}), ...(over.logoPos ? { logoPos: over.logoPos } : {}) };
    let prompt = customPrompt?.trim();
    if (!prompt) {
      prompt = await buildImagePrompt({ brandName: brand.name, kit, topic: it.topic, hook: it.kind === "story" ? `${it.hook} Vertical 9:16 story composition: a clear subject in the middle, calm areas at the top and bottom for interface and text overlay.`.trim() : it.hook, body: it.body, notes: await brandNotes(orgId, it.brand_id) });
    }
    const raw = await generateImage(prompt, over.aspect ?? (it.kind === "story" ? "portrait" : kit.aspect ?? "square"), { model });
    const logo = await one<{ id: string }>("select id from kz_assets where org_id=$1 and brand_id=$2 and kind='logo'", [orgId, it.brand_id]);
    const done = await finalizeImage(raw, logo ? await loadAsset(orgId, logo.id) : null, kit, { story: it.kind === "story" });
    const assetId = await saveAsset(orgId, it.brand_id, "generated", `${it.topic.slice(0, 60)}.jpg`, done);
    // исходник без логотипа (position -2 — не слайд): по нему логотип потом меняется кодом, без новой генерации
    let rawId: string | null = null;
    try { rawId = await saveAsset(orgId, it.brand_id, "generated", "исходник", await rawCopy(raw), "исходник без логотипа", { itemId: it.id, position: -2 }); } catch { /* лимит хранилища: логотип тогда меняется только пересозданием */ }
    const oldRaw = await one<{ r: string | null }>("select meta->>'imageRawId' r from kz_content_items where id=$1", [it.id]);
    await q("update kz_content_items set image_id=$2, meta = (meta - 'imageBusy' - 'imageError' - 'imageOwn' - 'imageRawId' - 'imageRawFor') || jsonb_build_object('imagePrompt',$3::text) || case when $4::text is null then '{}'::jsonb else jsonb_build_object('imageRawId',$4::text,'imageRawFor',$2::uuid::text) end, updated_at=now() where id=$1", [it.id, assetId, prompt, rawId]);
    if (oldRaw?.r) await q("delete from kz_assets where id=$1 and org_id=$2", [oldRaw.r, orgId]);
    if (it.image_id) await dropAsset(orgId, it.image_id); // прежняя версия остаётся, только если её сохранили как версию материала
    return { ok: true };
  } catch (e) {
    await refund(orgId, cost, "ошибка генерации картинки", it.id);
    await release();
    return { ok: false, error: `Картинка не создана, токены возвращены: ${(e as Error).message}` };
  }
}

/** Ставит материал в очередь на все каналы завода. Повтор для упавшей публикации — переводит её обратно в queued. */
export async function enqueue(orgId: string, itemId: string): Promise<Result> {
  try { await requireFeature(orgId, "autopublish"); } catch (e) { return { ok: false, error: (e as Error).message }; }
  const row = await one<{ factory_id: string; brand_id: string; channel_ids: string[]; body: string; status: string; kind: string; crossposting:boolean }>(
    // материалы автоленты не принадлежат заводу: каналы лежат в meta.channelIds
    `select (i.meta->>'crossposting')='true' crossposting,i.factory_id,i.brand_id,case when jsonb_array_length(coalesce(i.meta->'channelIds','[]'::jsonb))>0 or f.channel_ids is null then array(select jsonb_array_elements_text(coalesce(i.meta->'channelIds','[]'::jsonb))::uuid) else f.channel_ids end channel_ids,i.body,i.status,i.kind
       from kz_content_items i left join kz_factories f on f.id=i.factory_id
      where i.id=$1 and i.org_id=$2`, [itemId, orgId]);
  if (!row) return { ok: false, error: "Материал не найден" };
  if (row.kind === "email" || row.kind === "guide") return { ok: false, error: row.kind === "email" ? "Рассылку нельзя опубликовать в соцсети: скачайте письмо или скопируйте HTML и отправьте через свой сервис рассылок." : "Гайд не публикуется в соцсети: скачайте его и отдавайте как лид-магнит, а в соцсетях сделайте пост-анонс." };
  if (row.kind === "reels") return { ok: false, error: "Сценарий ролика нельзя опубликовать как пост: снимите видео по сценарию и выложите его сами. Видео сервис пока не создаёт." };
  if (!row.body.trim() && row.kind !== "poll" && !row.crossposting) return { ok: false, error: "Нет текста для публикации" };
  if (!["ready", "scheduled", "failed"].includes(row.status)) return { ok: false, error: "Материал не готов к публикации" };
  // SEO-статьи идут только на сайты (WordPress, webhook), обычные посты — только в соцсети
  const chans = await q<{ id: string }>("select id from kz_channels where org_id=$1 and status='active' and id = any($2::uuid[]) and brand_id=$6 and (case when $4::boolean then kind = any($3::text[]) else not (kind = any($5::text[])) end)", [orgId, row.channel_ids, SITE_CHANNELS, row.kind === "seo", ARTICLE_ONLY, row.brand_id]);
  if (!chans.length) return { ok: false, error: row.kind === "seo" ? "Для SEO-статей подключите канал WordPress или Webhook и выберите его в настройках публикации завода" : "У завода не выбраны каналы публикации. На странице завода в блоке «Публикация» нажмите на нужный канал (он сохраняется сразу). Для постов подходят Telegram, VK, MAX и Webhook" };
  const unknown = await one("select id from kz_publications where org_id=$1 and item_id=$2 and status='unknown'",[orgId,itemId]);
  if(unknown)return {ok:false,error:"Есть отправка без подтверждения. Проверьте канал и укажите результат в карточке материала."};
  const checks = await reviewPublication(orgId,itemId);
  const issues = checks.filter(c=>chans.some(ch=>ch.id===c.id)).flatMap(c=>c.errors.map(e=>`${c.title}: ${e}`));
  if(issues.length)return {ok:false,error:issues.join(". ")};
  await tx(async (run) => {
    for (const ch of chans) {
      await run(`insert into kz_publications(org_id,item_id,channel_id) values($1,$2,$3)
                 on conflict(item_id,channel_id) do update set status='queued',error=null,attempts=0,next_attempt_at=now(),updated_at=now()
                 where kz_publications.status='failed'`, [orgId, itemId, ch.id]);
    }
    await run("update kz_content_items set status='scheduled', scheduled_at=coalesce(scheduled_at,now()), updated_at=now() where id=$1", [itemId]);
  });
  return { ok: true };
}

/** Выпуск материалов, у которых наступило выбранное время (воркер). Возвращает сколько поставлено в очередь. */
async function releaseTimed(): Promise<{ queued: number; errors: string[] }> {
  const due = await q<{ id: string; org_id: string }>(
    `select id,org_id from kz_content_items where status='ready' and (meta->>'publishAt') is not null and (meta->>'publishAt')::timestamptz <= now() and not coalesce((meta->>'draft')::boolean,false) limit 20`);
  let queued = 0; const errors: string[] = [];
  for (const it of due) {
    await q("update kz_content_items set meta = meta - 'publishAt' where id=$1", [it.id]);
    const e = await enqueue(it.org_id, it.id);
    if (e.ok) queued++; else { errors.push(`timed ${it.id}: ${e.error}`); await q("update kz_content_items set meta = meta || jsonb_build_object('imageError',$2::text) where id=$1", [it.id, `Не опубликовалось в выбранное время: ${e.error}`]); }
  }
  return { queued, errors };
}

const MAX_ATTEMPTS = 3;

/** Подпись канала добавляется к постам и каруселям, но не к SEO-статьям и не дважды (если пост уже заканчивается ею). */
export { pollText };

export function withSignature(body: string, kind: string, signature?: string): string {
  const sig = (signature ?? "").trim();
  if (!sig || kind === "seo" || kind === "article" || body.trimEnd().endsWith(sig)) return body;
  return `${body.trimEnd()}\n\n${sig}`;
}

async function* claimPublications(limit:number,onlyItem?:string) {
  for(let index=0;index<limit;index++) {
    const jobs = await q<{ id: string; org_id: string; item_id: string; channel_id: string; attempts: number }>(
    `update kz_publications set status='sending', attempts=attempts+1, updated_at=now()
      where id in (select id from kz_publications where status='queued' and next_attempt_at <= now() and not exists (select 1 from kz_content_items ci where ci.id=kz_publications.item_id and ci.meta->'crossSchedule'->>kz_publications.channel_id::text is not null and (ci.meta->'crossSchedule'->>kz_publications.channel_id::text)::timestamptz>now()) and not exists (select 1 from kz_orgs so where so.id=kz_publications.org_id and so.suspended) ${onlyItem ? "and item_id=$2" : ""}
                    order by next_attempt_at limit $1 for update skip locked)
      returning id,org_id,item_id,channel_id,attempts`, onlyItem ? [1, onlyItem] : [1]);
    if(!jobs.length)return;
    yield jobs[0];
  }
}
/** Отправка очереди. Строки захватываются `for update skip locked` — параллельные тики не пересекаются. */
export async function processQueue(limit = 10, onlyItem?: string): Promise<{ sent: number; failed: number; retried: number }> {
  // После прерванной отправки результат проверяет человек: автоматический повтор мог бы создать дубль.
  await q("update kz_publications set status='unknown',error='Отправка прервалась без подтверждения. Проверьте канал перед повтором.', updated_at=now() where status='sending' and updated_at < now() - interval '10 minutes'");
  const jobs = claimPublications(limit,onlyItem);
  const out = { sent: 0, failed: 0, retried: 0 };
  for await (const j of jobs) {
    let deliveryStarted=false,itemTopic="материал";
    const heartbeat=setInterval(()=>{void q("update kz_publications set updated_at=now() where id=$1 and status='sending' and attempts=$2",[j.id,j.attempts]).catch(()=>{});},30000);
    try {
    const ch = await one<{ kind: string; credentials: unknown; signature: string }>("select kind,credentials,signature from kz_channels where status='active' and id=$1 and org_id=$2 and brand_id=(select brand_id from kz_content_items where id=$3 and org_id=$2)", [j.channel_id, j.org_id, j.item_id]);
    const item = await one<{ topic: string; body: string; image_id: string | null; kind: string; meta: { seo?: { title: string; description: string; slug: string; keywords: string[] }; crossSettings?:CrossSettingsType;crossVideo?:string;poll?: PollMeta;crossMedia?:string[]; variants?: Record<string, string>;editorial?:unknown;editorialPending?:boolean;editorialRejectedHash?:string } }>("select topic,body,image_id,kind,meta from kz_content_items where id=$1", [j.item_id]);
    itemTopic=item?.topic||"материал";
    // инфографика — одна готовая картинка; у остальных материалов — картинка к посту (у карусели свои слайды)
    const infoAsset = item?.kind === "infographic" ? (await carouselAssets(j.item_id))[0] : undefined;
    const img = infoAsset ? await loadAsset(j.org_id, infoAsset.id) : item?.image_id && item.kind !== "carousel" ? await loadAsset(j.org_id, item.image_id) : null;
    // карусель: все слайды по порядку (загружаем только своими файлами организации)
    const slideAssets = item?.meta.crossMedia?.length ? item.meta.crossMedia.map(id=>({id})) : item?.kind === "carousel" ? await carouselAssets(j.item_id) : [];
    const slides = slideAssets.length ? (await Promise.all(slideAssets.map((a) => loadAsset(j.org_id, a.id)))).filter((a): a is NonNullable<typeof a> => !!a).map((a) => ({ data: a.data, mime: a.mime })) : [];
      if (item?.image_id && item.kind !== "carousel" && !img || infoAsset && !img || item?.kind === "carousel" && (!slides.length || slides.length !== slideAssets.length) || slideAssets.length!==slides.length) throw new PublishError("Изображения материала недоступны. Восстановите или создайте их заново перед публикацией.");
      const prov = ch && providerFor(ch.kind);
      if (!ch || !prov) throw new PublishError("Канал удалён или не поддерживается");
      // ссылки на сайт из настроек завода получают UTM-метки или короткий адрес со счётчиком; SEO-статьи не трогаем
      const fx = item && item.kind !== "seo" ? await one<{ brief: unknown; name: string }>("select f.brief,b.name from kz_content_items i left join kz_factories f on f.id=i.factory_id and f.org_id=i.org_id and f.brand_id=i.brand_id join kz_brands b on b.id=i.brand_id and b.org_id=i.org_id where i.id=$1", [j.item_id]) : null;
      const st = cleanSettings(fx?.brief);
      const outText = await prepareLinks(withSignature(pollText(crossText(textForChannel(item?.body ?? "", item?.meta?.variants, ch.kind), item?.meta?.crossSettings || {link:"",source:"",firstComment:"",disableNotifications:false,protectContent:false,disablePreview:false}), item?.meta?.poll, ch.kind), item?.kind ?? "post", ch.signature), { orgId: j.org_id, itemId: j.item_id, channelId: j.channel_id, channelKind: ch.kind, ownLink: st.link, mode: st.linkMode, brandName: fx?.name ?? "" });
      const video=item?.meta.crossVideo?await loadAsset(j.org_id,item.meta.crossVideo):null;
      if(item?.meta.crossVideo&&!video)throw new PublishError('Видеофайл недоступен');
      const publishingCredentials = ch.kind === "vk"
        ? await vkPublishingCredentials(j.org_id,j.channel_id,ch.credentials,!!img||slides.length>0,!!video)
        : await socialChannelCredentials(j.org_id,j.channel_id,ch.kind,ch.credentials);
      deliveryStarted=true;
      const r = await prov.publish({ text: outText, settings:item?.meta.crossSettings,video:video?{data:video.data,mime:video.mime}:undefined, publicationId: j.id, imageUrls: slides.length ? slideAssets.map(a => pubImageUrl(a.id)).filter((u): u is string => !!u) : undefined, poll: item?.meta.crossSettings?.poll || (hasOptions(item?.meta?.poll) && ch.kind === "telegram" ? item?.meta?.poll : undefined), image: img ? { data: img.data, mime: img.mime } : undefined, imageUrl: slides.length ? (slideAssets[0] ? pubImageUrl(slideAssets[0].id) : undefined) : img ? pubImageUrl(infoAsset?.id ?? item!.image_id!) : undefined, images: slides.length ? slides : undefined, article: item?.kind === "seo" && item.meta?.seo ? { ...item.meta.seo, keywords: item.meta.seo.keywords ?? [], html: publicizeImages(item.body) } : undefined }, publishingCredentials);
      await q("update kz_publications set status='published', external_url=$2, error=$3, external_id=$4,published_at=now(), updated_at=now() where id=$1", [j.id, r.url, r.warning ?? null, r.externalId]);
      out.sent++;
      if (item?.meta?.crossSettings?.notifyPublished !== false) void notify(j.org_id, { kind: "published", title: `Опубликовано: ${(item?.topic ?? "материал").slice(0, 90)}`, body: ch.kind === "vk" ? "ВКонтакте" : ch.kind === "telegram" ? "Telegram" : ch.kind === "max" ? "MAX" : ch.kind, href: r.url || (await itemLink(j.item_id)), dedupe: `pub:${j.id}` });
    } catch (e) {
      const uncertain = e instanceof PublishError ? e.uncertain : deliveryStarted;
      const retryable = e instanceof PublishError ? e.retryable : false;
      const msg = (e as Error).message.slice(0, 500);
      if (uncertain) {
        await q("update kz_publications set status='unknown',error=$2,updated_at=now() where id=$1", [j.id,msg]);
        out.failed++;
      } else if (retryable && j.attempts < MAX_ATTEMPTS) {
        await q("update kz_publications set status='queued', error=$2, next_attempt_at=now()+($3||' minutes')::interval, updated_at=now() where id=$1", [j.id, msg, String(5 * j.attempts)]);
        out.retried++;
      } else {
        await q("update kz_publications set status='failed', error=$2, updated_at=now() where id=$1", [j.id, msg]);
        out.failed++;
        void notify(j.org_id, { kind: "publish_failed", title: `Не удалось опубликовать: ${itemTopic.slice(0, 80)}`, body: msg.slice(0, 200), href: await itemLink(j.item_id), dedupe: `pubfail:${j.id}` });
      }
    }
    finally { clearInterval(heartbeat); }
    await settleItem(j.item_id);
  }
  return out;
}

/** Итог по материалу: хоть одна публикация ушла → published; все упали → обратно в ready (можно повторить). */
export async function settleItem(itemId: string) {
  const s = await one<{ pending: string; ok: string; bad: string }>(
    `select count(*) filter (where status in ('queued','sending','unknown')) pending, count(*) filter (where status='published') ok,
            count(*) filter (where status='failed') bad from kz_publications where item_id=$1`, [itemId]);
  if (!s || Number(s.pending) > 0) return;
  if (Number(s.ok) > 0) await q("update kz_content_items set status='published', updated_at=now() where id=$1", [itemId]);
  else if (Number(s.bad) > 0) await q("update kz_content_items set status='ready', scheduled_at=null, updated_at=now() where id=$1", [itemId]);
}

function nowIn(tz: string) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(new Date()).map((x) => [x.type, x.value]));
  const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday);
  return { date: `${p.year}-${p.month}-${p.day}`, dow, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

/**
 * Повторные публикации «вечнозелёных» материалов: у опубликованного поста или карусели можно включить повтор раз в N дней.
 * Каждый раз создаётся копия (текст, картинки) в статусе «готов»: она публикуется по обычному расписанию автопубликации или после ручного подтверждения.
 * Пока предыдущая копия не вышла, новая не создаётся.
 */
export async function spawnRepeats(limit = 5): Promise<number> {
  const rows = await q<{ id: string; org_id: string; factory_id: string; brand_id: string; kind: string; topic: string; hook: string; body: string; image_id: string | null; meta: Record<string, unknown> }>(
    `select i.id,i.org_id,i.factory_id,i.brand_id,i.kind,i.topic,i.hook,i.body,i.image_id,i.meta
       from kz_content_items i join kz_factories f on f.id=i.factory_id
      where i.status='published' and i.kind in ('post','carousel','story') and coalesce((i.meta->'repeat'->>'left')::int,0) > 0 and f.status='active'
        and not exists (select 1 from kz_orgs o where o.id=i.org_id and o.suspended)
        and (select max(p.published_at) from kz_publications p where p.item_id=i.id and p.status='published') < now() - make_interval(days => coalesce((i.meta->'repeat'->>'days')::int, 30))
        and not exists (select 1 from kz_content_items c where c.meta->>'repeatOf' = i.id::text and c.status in ('approved','generating','ready','scheduled'))
      order by i.updated_at limit $1`, [limit]);
  let n = 0;
  for (const r of rows) {
    await tx(async (run) => {
      const [left] = await run<{ left: number }>("update kz_content_items set meta = jsonb_set(meta,'{repeat,left}', to_jsonb(((meta->'repeat'->>'left')::int - 1))), updated_at=now() where id=$1 and coalesce((meta->'repeat'->>'left')::int,0) > 0 returning (meta->'repeat'->>'left')::int as \"left\"", [r.id]);
      if (!left) return;
      const meta = { repeatOf: r.id, ...(r.meta.carousel ? { carousel: r.meta.carousel } : {}), ...(r.meta.postType ? { postType: r.meta.postType } : {}) };
      const [c] = await run<{ id: string }>(
        "insert into kz_content_items(org_id,factory_id,brand_id,kind,topic,hook,body,planned_for,status,meta) values($1,$2,$3,$4,$5,$6,$7,current_date,'ready',$8) returning id",
        [r.org_id, r.factory_id, r.brand_id, r.kind, r.topic, r.hook, r.body, JSON.stringify(meta)]);
      // слайды карусели и обложка копируются как есть, одиночная картинка — отдельной записью (чтобы удаление одной копии не трогало другую)
      await run(`insert into kz_assets(org_id,brand_id,kind,name,mime,width,height,size,data,note,item_id,position)
                 select org_id,brand_id,kind,name,mime,width,height,size,data,note,$2,position from kz_assets where item_id=$1`, [r.id, c.id]);
      if (r.image_id) {
        const [img] = await run<{ id: string }>("insert into kz_assets(org_id,brand_id,kind,name,mime,width,height,size,data,note) select org_id,brand_id,kind,name,mime,width,height,size,data,note from kz_assets where id=$1 returning id", [r.image_id]);
        if (img) await run("update kz_content_items set image_id=$2 where id=$1", [c.id, img.id]);
      }
      n++;
    });
  }
  return n;
}

export interface TickReport { stats: number; comments: number; sources: number; fetched: number; generated: number; planned: number; queued: number; sent: number; failed: number; retried: number; reaped: number; errors: string[] }

/** Один проход воркера. Вызывается внешним планировщиком каждые ~5 минут (/api/cron/tick). */
export async function tick(budgetMs = 200_000): Promise<TickReport> {
  await ensurePrices(true); // цены администратора подхватываются воркером на каждом проходе
  const t0 = Date.now();
  const rep: TickReport = { stats: 0, comments: 0, sources: 0, fetched: 0, generated: 0, planned: 0, queued: 0, sent: 0, failed: 0, retried: 0, reaped: 0, errors: [] };

  rep.reaped = await recoverGenerations();

  const urgent=await processQueue(15);rep.sent+=urgent.sent;rep.failed+=urgent.failed;rep.retried+=urgent.retried;
  // 1) полный автомат: одобряем идеи заводов с approval=auto
  await q(`update kz_content_items i set status='approved', updated_at=now() from kz_factories f
            where i.factory_id=f.id and f.status='active' and f.approval='auto' and i.status='idea' and not exists (select 1 from kz_orgs so where so.id=f.org_id and so.suspended)`);

  // 2) автопополнение плана: у автозаводов осталось меньше 3 идей вперёд — докидываем 7 дней (с баланса организации)
  const low = await q<{ id: string; org_id: string }>(
    `select f.id,f.org_id from kz_factories f where f.status='active' and f.approval='auto' and f.autopublish and not exists (select 1 from kz_orgs so where so.id=f.org_id and so.suspended)
        and (select count(*) from kz_content_items i where i.factory_id=f.id and i.status in ('idea','approved') and i.planned_for >= current_date) < 3
        and (select balance_kop >= $1 or unlimited or unlimited_until>now() or (plan_until>now() and jsonb_array_length(coalesce(plan_terms->'unlimitedModels','[]'::jsonb))>0) from kz_orgs o where o.id=f.org_id) limit 3`, [PRICES.plan_day * 7]);
  for (const f of low) {
    if (Date.now() - t0 > budgetMs) break;
    const r = await buildPlan(f.org_id, f.id, 7);
    if (r.ok) rep.planned++; else rep.errors.push(`plan ${f.id}: ${r.error}`);
  }

  // 3) генерация одобренных материалов, срок которых настал. Берём только тех, у кого хватает денег — иначе один
  //    пустой баланс занимал бы очередь всех остальных.
  const todo = await q<{ id: string; org_id: string }>(
    `select i.id,i.org_id from kz_content_items i join kz_factories f on f.id=i.factory_id join kz_orgs o on o.id=i.org_id
      where f.status='active' and not o.suspended and i.status='approved' and i.planned_for <= current_date + 1
        and (o.unlimited or o.unlimited_until>now() or (o.plan_until>now() and jsonb_array_length(coalesce(o.plan_terms->'unlimitedModels','[]'::jsonb))>0) or o.balance_kop >= case i.kind when 'carousel' then $1::int when 'article' then $2::int when 'reels' then $3::int when 'guide' then $5::int else $4::int end)
      order by i.planned_for limit 4`, [PRICES.carousel + PRICES.image, PRICES.article, PRICES.reels, PRICES.post, PRICES.guide]);
  for (const it of todo) {
    if (Date.now() - t0 > budgetMs - 60_000) break;
    const r = await buildItem(it.org_id, it.id);
    const tp = (await one<{ topic: string }>("select topic from kz_content_items where id=$1", [it.id]))?.topic ?? "материал";
    if (r.ok) { rep.generated++; void notify(it.org_id, { kind: "material_ready", title: `Материал готов: ${tp.slice(0, 90)}`, href: await itemLink(it.id), dedupe: `ready:${it.id}` }); }
    else { rep.errors.push(`item ${it.id}: ${r.error}`); void notify(it.org_id, { kind: "generation_failed", title: `Не удалось создать материал: ${tp.slice(0, 80)}`, body: String(r.error ?? "").slice(0, 200), href: await itemLink(it.id), dedupe: `genfail:${it.id}` }); }
  }

  // 3.5) материалы, которым человек выбрал дату и время выхода
  try { const t = await releaseTimed(); rep.queued += t.queued; rep.errors.push(...t.errors.slice(0, 2)); } catch (e) { rep.errors.push(`timed: ${(e as Error).message}`); }

  // 4) расписание автопубликации: сколько слотов дня уже прошло минус сколько уже опубликовано/запланировано сегодня
  const facs = await q<{ id: string; org_id: string; schedule: { days: number[]; times: string[]; tz: string } }>(
    "select id,org_id,schedule from kz_factories where status='active' and autopublish and cardinality(channel_ids)>0 and not exists (select 1 from kz_orgs so where so.id=kz_factories.org_id and so.suspended)");
  for (const f of facs) {
    const tz = f.schedule.tz || "Europe/Moscow";
    const n = nowIn(tz);
    if (!f.schedule.days.includes(n.dow)) continue;
    const passed = f.schedule.times.filter((t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m <= n.minutes; }).length;
    const done = Number((await one<{ c: string }>(
      "select count(*) c from kz_content_items where factory_id=$1 and scheduled_at is not null and (scheduled_at at time zone $2)::date = $3::date", [f.id, tz, n.date]))!.c);
    const slots = passed - done;
    if (slots <= 0) continue;
    // черновики и материалы с выбранным временем выпускаются не по слотам расписания
    const ready = await q<{ id: string }>("select id from kz_content_items where factory_id=$1 and status='ready' and kind not in ('reels','email','guide') and planned_for <= $2::date and not coalesce((meta->>'draft')::boolean,false) and (meta->>'publishAt') is null order by planned_for limit $3", [f.id, n.date, slots]);
    for (const r of ready) { const e = await enqueue(f.org_id, r.id); if (e.ok) rep.queued++; else rep.errors.push(`enqueue ${r.id}: ${e.error}`); }
  }

  // 4.5) мониторинг: опрос источников, давно не обновлявшихся
  try { const p = await pollDue(8); rep.sources = p.polled; rep.fetched = p.added; } catch (e) { rep.errors.push(`monitor: ${(e as Error).message}`); }
  try { const fl = await runFlows(Math.max(20_000, budgetMs - (Date.now() - t0) - 60_000)); rep.errors.push(...fl.errors.slice(0, 2)); } catch (e) { rep.errors.push(`flows: ${(e as Error).message}`); }

  // статистика опубликованных постов и новые комментарии (сбой площадки не должен ронять остальной проход)
  try { const cc = await collectCompetitors(4); rep.errors.push(...cc.errors.slice(0, 2)); } catch (e) { rep.errors.push(`competitors: ${(e as Error).message}`); }
  try { await spawnRepeats(); } catch (e) { rep.errors.push(`repeats: ${(e as Error).message}`); }
  try { const s = await collectStats(40); rep.stats = s.updated; rep.errors.push(...s.errors.slice(0, 3)); } catch (e) { rep.errors.push(`stats: ${(e as Error).message}`); }
  try { const x = await collectExternal(12); rep.errors.push(...x.errors.slice(0, 2)); } catch (e) { rep.errors.push(`external: ${(e as Error).message}`); }
  try { const m = await collectMembers(20); rep.errors.push(...m.errors.slice(0, 2)); } catch (e) { rep.errors.push(`members: ${(e as Error).message}`); }
  try { const c = await collectComments(15); rep.comments = c.added; rep.errors.push(...c.errors.slice(0, 3)); } catch (e) { rep.errors.push(`comments: ${(e as Error).message}`); }

  // сгенерированные картинки, на которые больше ничего не ссылается (материал удалён), не копим в БД
  await q("delete from kz_assets a where a.kind='generated' and a.item_id is null and a.created_at < now() - interval '1 hour' and a.note <> 'вложение чата' and not exists (select 1 from kz_content_items i where i.image_id=a.id)").catch(() => {});
  await q("delete from kz_assets a where a.note='вложение чата' and a.created_at < now() - interval '30 days'").catch(() => {});

  // 5) отправка очереди
  const s = await processQueue(15);
  rep.sent += s.sent; rep.failed += s.failed; rep.retried += s.retried;
  // отчёт последнего прохода — для раздела «Система» в админке платформы (виден, работает ли cron)
  await q("insert into kz_kv(key,value) values('last_tick',$1) on conflict(key) do update set value=excluded.value, updated_at=now()", [JSON.stringify({ ...rep, ms: Date.now() - t0 })]).catch(() => {});
  try { const {checkOperations}=await import("./operations");await checkOperations(); } catch { /* monitor has its own scheduler as well */ }
  try { await runNotifyJobs(); } catch { /* уведомления необязательны */ }
  return rep;
}


/** Логотип на готовой картинке: положение, размер, отступ. Только код, без нейросети и без денег: берётся исходник без логотипа и накладывается логотип из брендбука. */
export async function reapplyLogo(orgId: string, itemId: string, over: { logoPos?: LogoPos; logoScale?: number; logoMargin?: number }): Promise<{ ok: true } | { ok: false; error: string; needRegen?: boolean }> {
  const it = await one<{ brand_id: string; kind: string; image_id: string | null; raw: string | null; rawFor: string | null }>(
    "select brand_id,kind,image_id,meta->>'imageRawId' raw,meta->>'imageRawFor' \"rawFor\" from kz_content_items where id=$1 and org_id=$2", [itemId, orgId]);
  if (!it?.image_id) return { ok: false, error: "У материала нет картинки" };
  if (!it.raw || it.rawFor !== it.image_id) return { ok: false, error: "Для этой картинки нет исходника без логотипа (она создана раньше или заменена вручную)", needRegen: true };
  const [raw, brand, logoRow] = await Promise.all([
    loadAsset(orgId, it.raw),
    one<{ kit: unknown }>("select kit from kz_brands where id=$1 and org_id=$2", [it.brand_id, orgId]),
    one<{ id: string }>("select id from kz_assets where org_id=$1 and brand_id=$2 and kind='logo'", [orgId, it.brand_id]),
  ]);
  if (!raw) return { ok: false, error: "Исходник картинки не найден", needRegen: true };
  if (!logoRow) return { ok: false, error: "В брендбуке нет логотипа: загрузите его в разделе «Бренды»" };
  await snapshot(orgId, itemId, "до смены логотипа");
  const base = cleanKit(brand?.kit);
  const kit = cleanKit({ ...base, ...(over.logoPos ? { logoPos: over.logoPos } : {}), ...(over.logoScale ? { logoScale: over.logoScale } : {}), ...(over.logoMargin ? { logoMargin: over.logoMargin } : {}) });
  const done = await finalizeImage(raw.data, await loadAsset(orgId, logoRow.id), kit, { story: it.kind === "story" });
  const topic = (await one<{ topic: string }>("select topic from kz_content_items where id=$1", [itemId]))?.topic ?? "";
  const assetId = await saveAsset(orgId, it.brand_id, "generated", `${topic.slice(0, 60)}.jpg`, done);
  await q("update kz_content_items set image_id=$2, meta = meta || jsonb_build_object('imageRawFor',$2::uuid::text), updated_at=now() where id=$1", [itemId, assetId]);
  await dropAsset(orgId, it.image_id);
  return { ok: true };
}
