import {
  cleanCrossSettings,
  MEDIA_KINDS,
  type CrossSettingsType,
} from "./crossposting/model";
import { cleanMaterialSource } from "./source-context";
import { tx } from "./db";
export interface CrossDraft {
  id: string;
  factory: string;
  body: string;
  kind: string;
  channels: string[];
  version: string;
  variants: Record<string, string>;
  mediaIds?: string[];
  schedule?: Record<string, string>;
  favorite?: boolean;
  settings?: CrossSettingsType;
  videoId?: string | null;
  videoMime?: string;
  source?: import("./source-context").MaterialSource;
}
export async function saveCrossDraft(org: string, input: CrossDraft) {
  if (!/^[a-f0-9-]{36}$/i.test(input.id)) throw Error("Некорректный ID");
  if (
    !["post", "article", "carousel"].includes(input.kind) ||
    input.body.length > 20000
  )
    throw Error("Проверьте формат и длину текста");
  return tx(async (run) => {
    const [factory] = await run<{ brand_id: string }>(
      "select brand_id from kz_factories where id::text=$1 and org_id=$2",
      [input.factory, org],
    );
    if (!factory) throw Error("Выберите завод");
    const ids = [...new Set(input.channels)];
    const channels = ids.length
      ? await run(
          "select id from kz_channels where id::text=any($1::text[]) and org_id=$2 and brand_id=$3 and status='active'",
          [ids, org, factory.brand_id],
        )
      : [];
    if (ids.length !== channels.length)
      throw Error("Каналы должны принадлежать выбранному бренду");
    const [old] = await run<{
      version: string;
      status: string;
      brand_id: string;
      meta: Record<string, unknown>;
    }>(
      "select updated_at::text version,status,brand_id,meta from kz_content_items where id::text=$1 and org_id=$2 for update",
      [input.id, org],
    );
    if (
      old &&
      (old.version !== input.version ||
        old.status !== "ready" ||
        !old.meta.crossposting ||
        !old.meta.draft ||
        old.meta.editorialPending)
    )
      throw Error("Черновик изменился или недоступен. Обновите страницу");
    const variants = Object.fromEntries(
      Object.entries(input.variants || {})
        .filter(
          ([k, v]) =>
            (MEDIA_KINDS as readonly string[]).includes(k) &&
            typeof v === "string",
        )
        .map(([k, v]) => [k, v.slice(0, 20000)]),
    );
    let mediaIds = [...new Set(input.mediaIds || [])];
    let videoId = input.videoId || null;
    if (old && old.brand_id !== factory.brand_id) {
      const replacements = new Map<string, string>();
      for (const id of new Set([...mediaIds, ...(videoId ? [videoId] : [])])) {
        const [asset] = await run<{
          id: string;
          size: number;
          brand_id: string;
        }>(
          "select id,size,brand_id from kz_assets where id::text=$1 and org_id=$2 and brand_id=any($3::uuid[])",
          [id, org, [old.brand_id, factory.brand_id]],
        );
        if (!asset) throw Error("Вложения недоступны");
        if (asset.brand_id === factory.brand_id) continue;
        const [usage] = await run<{ size: string }>(
          "select coalesce(sum(size),0)::text size from kz_assets where org_id=$1",
          [org],
        );
        if (Number(usage.size) + asset.size > 150 * 1024 * 1024)
          throw Error("Достигнут лимит хранилища (150 МБ)");
        const [copy] = await run<{ id: string }>(
          "insert into kz_assets(org_id,brand_id,kind,name,mime,width,height,size,data,note) select org_id,$3,'studio',name,mime,width,height,size,data,note from kz_assets where id::text=$1 and org_id=$2 returning id",
          [id, org, factory.brand_id],
        );
        replacements.set(id, copy.id);
      }
      mediaIds = mediaIds.map((id) => replacements.get(id) || id);
      if (videoId) videoId = replacements.get(videoId) || videoId;
    }
    if (mediaIds.length > 10) throw Error("Максимум 10 изображений");
    if (mediaIds.length) {
      const assets = await run(
        "select id from kz_assets where id::text=any($1::text[]) and org_id=$2 and brand_id=$3 and mime in ('image/jpeg','image/png','image/webp')",
        [mediaIds, org, factory.brand_id],
      );
      if (assets.length !== mediaIds.length)
        throw Error("Изображения должны принадлежать этому бренду");
    }
    const settings = cleanCrossSettings(input.settings);
    if (videoId) {
      const a = await run(
        "select id from kz_assets where id::text=$1 and org_id=$2 and brand_id=$3 and mime in ('video/mp4','video/webm','image/gif')",
        [videoId, org, factory.brand_id],
      );
      if (!a.length) throw Error("Видео недоступно");
    }
    const schedule = Object.fromEntries(
      Object.entries(input.schedule || {})
        .filter(([id, value]) => ids.includes(id) && !!value)
        .map(([id, value]) => {
          if (!Number.isFinite(Date.parse(value)))
            throw Error("Некорректное время канала");
          return [id, new Date(value).toISOString()];
        }),
    );
    const meta = {
      ...(input.source ? { source: cleanMaterialSource(input.source) } : {}),
      crossSettings: settings,
      crossVideo: videoId,
      crossFavorite: !!input.favorite,
      crossSchedule: schedule,
      draft: true,
      crossposting: true,
      channelIds: ids,
      variants,
      crossMedia: mediaIds,
    };
    const [saved] = old
      ? await run<{ version: string }>(
          "update kz_content_items set body=$3,topic=$4,kind=$5,image_id=null,meta=meta||$6::jsonb,factory_id=$7,brand_id=$8,updated_at=now() where id=$1 and org_id=$2 returning updated_at::text version",
          [
            input.id,
            org,
            input.body,
            input.body.split("\n")[0].slice(0, 200) || "Новый пост",
            input.kind,
            JSON.stringify(meta),
            input.factory,
            factory.brand_id,
          ],
        )
      : await run<{ version: string }>(
          "insert into kz_content_items(id,org_id,brand_id,factory_id,kind,topic,body,status,meta) values($1,$2,$3,$4,$5,$6,$7,'ready',$8::jsonb) returning updated_at::text version",
          [
            input.id,
            org,
            factory.brand_id,
            input.factory,
            input.kind,
            input.body.split("\n")[0].slice(0, 200) || "Новый пост",
            input.body,
            JSON.stringify(meta),
          ],
        );
    return saved.version;
  });
}
