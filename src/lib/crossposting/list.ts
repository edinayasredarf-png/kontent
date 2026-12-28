import { q } from "../db";
export interface CrossRow {
  kind?: string;
  video?: string | null;
  id: string;
  factory: string;
  topic: string;
  body: string;
  status: string;
  draft: boolean;
  image_id: string | null;
  brand: string;
  created: string;
  publish_at: string | null;
  favorite: boolean;
  media: string[];
  targets?: { channel: string; kind: string }[];
  publications: {
    id: string;
    channel: string;
    kind: string;
    status: string;
    url: string | null;
    error: string | null;
    at: string | null;
  }[];
}
export async function listCrossposts(org: string) {
  return q<CrossRow>(
    `select i.id,i.kind,i.meta->>'crossVideo' video,i.factory_id::text factory,i.topic,i.body,i.status,coalesce((i.meta->>'draft')::boolean,false) draft,i.image_id,b.name brand,i.created_at::text created,i.meta->>'publishAt' publish_at,coalesce((i.meta->>'crossFavorite')::boolean,false) favorite,coalesce(i.meta->'crossMedia','[]') media,
 coalesce((select jsonb_agg(jsonb_build_object('channel',c.title,'kind',c.kind)) from kz_channels c where c.org_id=i.org_id and c.brand_id=i.brand_id and c.id::text in (select jsonb_array_elements_text(coalesce(i.meta->'channelIds','[]')))),'[]') targets,
 coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'channel',ch.title,'kind',ch.kind,'status',p.status,'url',p.external_url,'error',p.error,'at',p.published_at)) from kz_publications p join kz_channels ch on ch.id=p.channel_id and ch.org_id=p.org_id where p.item_id=i.id and p.org_id=i.org_id),'[]') publications
 from kz_content_items i join kz_brands b on b.id=i.brand_id and b.org_id=i.org_id where i.org_id=$1 and i.meta->>'crossposting'='true' order by i.created_at desc limit 1000`,
    [org],
  );
}
