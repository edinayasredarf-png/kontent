import { NextRequest, NextResponse } from "next/server";
import { requireWriter } from "@/lib/auth";
import { one } from "@/lib/db";
import { saveAsset } from "@/lib/assets";
import { videoMime } from "@/lib/crossposting/media";
export async function POST(req: NextRequest) {
  const c = await requireWriter();
  try {
    const limit = 20 * 1024 * 1024;
    if (Number(req.headers.get("content-length")) > limit)
      throw Error("Максимальный размер — 20 МБ");
    const reader = req.body?.getReader();
    if (!reader) throw Error("Файл не выбран");
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const r = await reader.read();
      if (r.done) break;
      size += r.value.length;
      if (size > limit) {
        await reader.cancel();
        throw Error("Максимальный размер — 20 МБ");
      }
      chunks.push(r.value);
    }
    const id = req.nextUrl.searchParams.get("item") || "";
    const item = await one<{ brand_id: string }>(
      "select brand_id from kz_content_items where id::text=$1 and org_id=$2 and meta->>'crossposting'='true' and meta->>'draft'='true' and status='ready'",
      [id, c.org.id],
    );
    if (!item) throw Error("Черновик недоступен");
    const data = Buffer.concat(chunks),
      mime = videoMime(data);
    const asset = await saveAsset(
      c.org.id,
      item.brand_id,
      "studio",
      mime === "image/gif" ? "Анимация.gif" : "Видео.mp4",
      { data, mime, width: 0, height: 0 },
    );
    return NextResponse.json({ id: asset, mime });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
