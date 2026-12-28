import { one, q, tx } from "../db";
import { cleanCrossSettings, crossChecks } from "./model";
export async function planCrossDelivery(
  org: string,
  id: string,
  date: string,
  time: string,
  now = false,
) {
  return tx(async (run) => {
    const [item] = await run<{
      body: string;
      kind: string;
      status: string;
      image_id: string | null;
      meta: Record<string, any>;
      factory_id: string;
      brand_id: string;
    }>(
      "select body,kind,status,image_id,meta,factory_id,brand_id from kz_content_items where id::text=$1 and org_id=$2 for update",
      [id, org],
    );
    if (
      !item ||
      !item.meta.crossposting ||
      !item.meta.draft ||
      item.status !== "ready"
    )
      throw Error("Черновик недоступен или уже отправлен");
    const ids = item.meta.channelIds as string[];
    if (!Array.isArray(ids) || !ids.length) throw Error("Выберите каналы");
    const channels = await run<{ id: string; kind: string; title: string }>(
      "select id,kind,title from kz_channels where id::text=any($1::text[]) and org_id=$2 and brand_id=$3 and status='active'",
      [ids, org, item.brand_id],
    );
    if (channels.length !== ids.length) throw Error("Часть каналов недоступна");
    const settings = cleanCrossSettings(item.meta.crossSettings);
    const media = (item.meta.crossMedia || []) as string[];
    const allIds = [
      ...media,
      ...(item.meta.crossVideo ? [item.meta.crossVideo] : []),
    ];
    let videoMime: string | undefined;
    if (allIds.length) {
      const assets = await run<{ id: string; mime: string }>(
        "select id,mime from kz_assets where id::text=any($1::text[]) and org_id=$2 and brand_id=$3",
        [allIds, org, item.brand_id],
      );
      videoMime = assets.find((a) => a.id === item.meta.crossVideo)?.mime;
      if (assets.length !== new Set(allIds).size)
        throw Error("Вложения недоступны");
    }
    for (const c of channels) {
      const check = crossChecks(
        item.meta.variants?.[c.kind] ?? item.body,
        settings,
        item.kind,
        media.length || Number(!!item.image_id),
        !!item.meta.crossVideo,
        c.kind,
        videoMime,
      );
      if (check.errors.length)
        throw Error(`${c.title}: ${check.errors.join("; ")}`);
    }
    let schedule: Record<string, string> = {};
    let earliest: string | null = null;
    if (!now) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time))
        throw Error("Укажите дату и время");
      const [base] = await run<{ at: string }>(
        "select (($3||' '||$4)::timestamp at time zone coalesce(schedule->>'tz','Europe/Moscow'))::text at from kz_factories where id=$1 and org_id=$2",
        [item.factory_id, org, date, time],
      );
      if (!base) throw Error("Завод недоступен");
      const stamp = Date.parse(base.at);
      if (!Number.isFinite(stamp)) throw Error("Некорректная дата");
      for (const c of channels) {
        const at =
          item.meta.crossSchedule?.[c.id] || new Date(stamp).toISOString();
        if (!Number.isFinite(Date.parse(at)) || Date.parse(at) <= Date.now())
          throw Error(`${c.title}: время уже прошло`);
        schedule[c.id] = new Date(at).toISOString();
      }
      earliest = Object.values(schedule).sort()[0];
    }
    await run(
      "update kz_content_items set meta=(meta-'draft'-'publishAt')||jsonb_build_object('crossSchedule',$3::jsonb)||case when $4::text is null then '{}'::jsonb else jsonb_build_object('publishAt',$4::text) end,planned_for=coalesce($4::timestamptz,now())::date,updated_at=now() where id=$1 and org_id=$2",
      [id, org, JSON.stringify(schedule), earliest],
    );
  });
}
export async function cancelCrossDelivery(org: string, id: string) {
  return tx(async (run) => {
    const [it] = await run<{ status: string }>(
      "select status from kz_content_items where id::text=$1 and org_id=$2 and meta->>'crossposting'='true' for update",
      [id, org],
    );
    if (!it) throw Error("Публикация не найдена");
    const pubs = await run<{ status: string }>(
      "select status from kz_publications where item_id::text=$1 and org_id=$2 for update",
      [id, org],
    );
    if (
      pubs.some((p) => ["published", "sending", "unknown"].includes(p.status))
    )
      throw Error("Отправка уже началась. Отменить её нельзя");
    await run(
      "delete from kz_publications where item_id::text=$1 and org_id=$2 and status in ('queued','failed')",
      [id, org],
    );
    await run(
      "update kz_content_items set status='ready',meta=(meta-'publishAt'-'crossSchedule')||'{\"draft\":true}'::jsonb,updated_at=now() where id::text=$1 and org_id=$2",
      [id, org],
    );
  });
}
