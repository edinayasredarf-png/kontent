alter table kz_publications drop constraint if exists kz_publications_status_check;
alter table kz_publications add constraint kz_publications_status_check check(status in ('queued','sending','published','failed','unknown'));
alter table kz_publications add column if not exists external_id text;
create index if not exists publication_unresolved on kz_publications(org_id,updated_at) where status='unknown';
-- Preserve the receipt of an in-flight generation started by the previous release.
update kz_content_items i set meta=i.meta||jsonb_build_object('generationChargeId',w.id::text,'generationUnits',w.nominal_units::text)
from kz_wallet_tx w where i.status='generating' and not(i.meta?'generationChargeId') and w.id=(select w2.id from kz_wallet_tx w2 where w2.org_id=i.org_id and w2.ref=i.id and w2.nominal_units>w2.refunded_units and w2.created_at>=i.updated_at-interval '1 minute' and w2.reason like '%Генерация:%' order by w2.created_at desc limit 1);
