import { botConfigured, botLink, botUsername } from "@/lib/max-bot";
import { can } from "@/lib/roles";
import { pageCtx } from "@/lib/auth";
import { q, one } from "@/lib/db";
import { CrosspostingWorkspace } from "@/components/CrosspostingWorkspace";
import { PRICES } from "@/lib/wallet";
import { tokens } from "@/lib/tokens";
import type { CrossDraft } from "@/lib/crossposting-store";
import { listCrossposts } from "@/lib/crossposting/list";
export const maxDuration = 300;
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string; factory?: string }>;
}) {
  const c = await pageCtx("write"),
    sp = await searchParams;
  const [factories, channels, rows] = await Promise.all([
    q<{ id: string; name: string; brand_id: string }>(
      "select id,name,brand_id from kz_factories where org_id=$1 order by name",
      [c.org.id],
    ),
    q<{ id: string; title: string; kind: string; brand_id: string }>(
      "select id,title,kind,brand_id from kz_channels where org_id=$1 and status='active' and kind<>'wordpress' order by title",
      [c.org.id],
    ),
    listCrossposts(c.org.id),
  ]);
  const initial = sp.edit
    ? await one<CrossDraft & { image_id: string | null }>(
        `select id,factory_id::text factory,body,kind,image_id,updated_at::text version,coalesce(meta->'channelIds','[]') channels,coalesce(meta->'variants','{}') variants,coalesce(meta->'crossSchedule','{}') schedule,coalesce(meta->'crossMedia','[]') "mediaIds",meta->'source' source,meta->'crossSettings' settings,meta->>'crossVideo' "videoId",(select mime from kz_assets where id::text=meta->>'crossVideo' and org_id=$2) "videoMime",coalesce((meta->>'crossFavorite')::boolean,false) favorite from kz_content_items where id::text=$1 and org_id=$2 and meta->>'crossposting'='true' and meta->>'draft'='true'`,
        [sp.edit, c.org.id],
      )
    : null;
  return (
    <CrosspostingWorkspace
      key={initial?.id || "new"}
      rows={sp.factory ? rows.filter((r) => r.factory === sp.factory) : rows}
      factories={factories}
      channels={channels}
      price={c.org.unlimited ? "без списания" : tokens(PRICES.edit)}
      generatePrice={c.org.unlimited ? "без списания" : tokens(PRICES.post)}
      imagePrice={c.org.unlimited ? "без списания" : tokens(PRICES.image)}
      initial={initial || undefined}
      manage={can(c.org.role, "manage")}
      maxBot={
        botConfigured() ? { name: botUsername(), link: botLink() } : undefined
      }
      storageScope={`${c.org.id}:${c.user.id}`}
    />
  );
}
