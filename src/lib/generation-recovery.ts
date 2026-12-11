import { q } from "./db";
import { refund } from "./wallet";
/** Recovery is resumable: a crash after claiming the item cannot lose its refund receipt. */
export async function recoverGenerations(): Promise<number> {
  await q(`update kz_content_items set status='failed',updated_at=now(),meta=meta||'{"recoveryPending":true}'::jsonb
    where status='generating' and updated_at<now()-interval '10 minutes'`);
  await q(`update kz_content_items set meta=(meta-'editorialPending')||'{"editorialNeedsReview":true}'::jsonb where status='ready' and meta->>'editorialPending'='true' and updated_at<now()-interval '10 minutes'`);
  const rows = await q<{id:string;org_id:string;meta:Record<string,string>}>("select id,org_id,meta from kz_content_items where status='failed' and meta->>'recoveryPending'='true' limit 30");
  for (const row of rows) {
    if (row.meta.generationChargeId) await refund(row.org_id, Number(row.meta.generationUnits || 0), "генерация прервана", row.id, row.meta.generationChargeId);
    await q("update kz_content_items set cost_kop=0,meta=(meta-'recoveryPending'-'generationChargeId'-'generationUnits'-'editorialPending')||jsonb_build_object('generationError',$2::text) where id=$1 and status='failed' and meta->>'generationAttempt' is not distinct from $3::text", [row.id,"Создание прервалось. Списанные за эту попытку токены возвращены; можно повторить.",row.meta.generationAttempt??null]);
  }
  return rows.length;
}
