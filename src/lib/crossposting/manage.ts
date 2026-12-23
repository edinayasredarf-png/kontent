import { q, tx } from "../db";
import { saveCrossDraft } from "../crossposting-store";

export async function copyCrosspost(org: string, id: string) {
  const [it] = await q<{
    factory: string;
    body: string;
    kind: string;
    image_id: string | null;
    meta: any;
  }>(
    "select factory_id::text factory,body,kind,image_id,meta from kz_content_items where id::text=$1 and org_id=$2 and meta->>'crossposting'='true'",
    [id, org],
  );
  if (!it) throw Error("Материал недоступен");
  const media = it.meta.crossMedia?.length
    ? it.meta.crossMedia
    : it.image_id
      ? [it.image_id]
      : [];
  const next = crypto.randomUUID();
  await saveCrossDraft(org, {
    id: next,
    factory: it.factory,
    body: it.body,
    kind: it.kind,
    version: "",
    channels: it.meta.channelIds || [],
    variants: it.meta.variants || {},
    mediaIds: media,
    source: it.meta.source,
    settings: it.meta.crossSettings,
    videoId: it.meta.crossVideo,
  });
  return next;
}

export async function deleteCrosspost(org: string, id: string) {
  return tx(async (run) => {
    const [item] = await run<{ status: string }>(
      "select status from kz_content_items where id::text=$1 and org_id=$2 and meta->>'crossposting'='true' for update",
      [id, org],
    );
    if (!item) throw Error("Материал недоступен");
    const pubs = await run<{ status: string }>(
      "select status from kz_publications where item_id::text=$1 and org_id=$2 for update",
      [id, org],
    );
    if (
      item.status === "generating" ||
      pubs.some((p) => ["sending", "unknown"].includes(p.status))
    )
      throw Error(
        "Дождитесь завершения отправки или уточните её результат перед удалением",
      );
    // Вложения остаются в библиотеке: они могут использоваться в копиях материала.
    await run(
      "update kz_assets set item_id=null where item_id::text=$1 and org_id=$2",
      [id, org],
    );
    await run("delete from kz_content_items where id::text=$1 and org_id=$2", [
      id,
      org,
    ]);
  });
}
