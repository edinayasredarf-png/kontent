import { cleanCrossSettings, crossChecks } from "./crossposting/model";
import { one, q, tx } from "./db";
import { checkPublication } from "./publishing/preflight";
import { textForChannel } from "./growth-lite";
import { CHANNEL_LABELS } from "./publishing/catalog";
export async function reviewPublication(orgId: string, itemId: string) {
  const item = await one<{
    body: string;
    kind: string;
    image_id: string | null;
    meta: {
      crossposting?: boolean;
      crossSettings?: unknown;
      crossMedia?: string[];
      crossVideo?: string;
      variants?: Record<string, string>;
      source?: { documents?: { status: string }[] };
    };
    videoMime: string | null;
    images: number;
    available: number;
  }>(
    `select i.body,i.kind,i.meta,i.image_id,(select a.mime from kz_assets a where a.org_id=i.org_id and a.id::text=i.meta->>'crossVideo') "videoMime",
 (select count(*)::int from kz_assets a where a.org_id=i.org_id and (case when jsonb_array_length(coalesce(i.meta->'crossMedia','[]'))>0 then a.id::text in (select jsonb_array_elements_text(i.meta->'crossMedia')) when i.kind in ('carousel','infographic') then a.item_id=i.id and a.position>=0 else a.id=i.image_id end)) images,
 (select count(*)::int from kz_assets a where a.org_id=i.org_id and octet_length(a.data)>0 and (case when jsonb_array_length(coalesce(i.meta->'crossMedia','[]'))>0 then a.id::text in (select jsonb_array_elements_text(i.meta->'crossMedia')) when i.kind in ('carousel','infographic') then a.item_id=i.id and a.position>=0 else a.id=i.image_id end)) available
 from kz_content_items i where i.id=$1 and i.org_id=$2`,
    [itemId, orgId],
  );
  if (!item) throw new Error("Материал недоступен");
  const channels = await q<{
    id: string;
    kind: string;
    title: string;
    signature: string;
  }>(
    `select c.id,c.kind,c.title,c.signature from kz_content_items i left join kz_factories f on f.id=i.factory_id and f.org_id=i.org_id join kz_channels c on c.org_id=i.org_id and c.brand_id=i.brand_id and c.status='active' and c.id=any(case when jsonb_array_length(coalesce(i.meta->'channelIds','[]'::jsonb))>0 then array(select jsonb_array_elements_text(i.meta->'channelIds')::uuid) else coalesce(f.channel_ids,'{}') end) where i.id=$1 and i.org_id=$2`,
    [itemId, orgId],
  );
  return channels.map((ch) => ({
    id: ch.id,
    title: `${CHANNEL_LABELS[ch.kind] || ch.kind} · ${ch.title}`,
    ...(item.meta.crossposting
      ? crossChecks(
          [textForChannel(item.body, item.meta.variants, ch.kind), ch.signature]
            .filter(Boolean)
            .join("\n\n"),
          cleanCrossSettings(item.meta.crossSettings),
          item.kind,
          item.images,
          !!item.meta.crossVideo,
          ch.kind,
          item.videoMime,
        )
      : checkPublication(
          {
            text: [
              textForChannel(item.body, item.meta.variants, ch.kind),
              ch.signature,
            ]
              .filter(Boolean)
              .join("\n\n"),
            kind: item.kind,
            images:
              item.images ||
              (item.image_id && item.kind !== "carousel" ? 1 : 0),
            availableImages: item.available,
            sourceIncomplete: item.meta?.source?.documents?.some(
              (d) => d.status !== "full",
            ),
          },
          ch.kind,
        )),
  }));
}
export async function resolveDelivery(
  orgId: string,
  id: string,
  published: boolean,
  url: string,
  confirmed: boolean,
) {
  if (!confirmed)
    throw new Error("Сначала проверьте канал и подтвердите результат");
  if (published) {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.username || u.password)
      throw new Error("Нужна HTTPS-ссылка на опубликованный пост");
  }
  return tx(async (run) => {
    const [p] = await run<{ item_id: string }>(
      "select item_id from kz_publications where id=$1 and org_id=$2 and status='unknown' for update",
      [id, orgId],
    );
    if (!p) throw new Error("Неопределённая отправка не найдена");
    await run(
      published
        ? "update kz_publications set status='published',external_url=$3,external_id=$4,error=null,published_at=now(),updated_at=now() where id=$1 and org_id=$2"
        : "update kz_publications set status='queued',error=null,next_attempt_at=now(),updated_at=now() where id=$1 and org_id=$2",
      published ? [id, orgId, url, `manual:${url}`] : [id, orgId],
    );
    return p.item_id;
  });
}
