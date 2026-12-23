import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { copyCrosspost, deleteCrosspost } from "../src/lib/crossposting/manage";
import { saveCrossDraft } from "../src/lib/crossposting-store";

test("copies legacy attachments, switches factory and brand preserving media, deletes cards without breaking copies", async () => {
  const db = await PGlite.create();
  const g = globalThis as typeof globalThis & { _pool?: unknown },
    previous = g._pool;
  try {
    await db.exec(
      await readFile(
        new URL("../db/adminer-schema.sql", import.meta.url),
        "utf8",
      ),
    );
    g._pool = {
      query: db.query.bind(db),
      connect: async () => ({ query: db.query.bind(db), release() {} }),
    };
    const sql = async (s: string, p: unknown[] = []) =>
      (await db.query<any>(s, p)).rows;
    const [o] = await sql(
      "insert into kz_orgs(name) values('Manage') returning id",
    );
    const brands = [];
    const factories = [];
    for (const name of ["One", "Two"]) {
      const [b] = await sql(
        "insert into kz_brands(org_id,name) values($1,$2) returning id",
        [o.id, name],
      );
      brands.push(b.id);
      const [f] = await sql(
        "insert into kz_factories(org_id,brand_id,name) values($1,$2,$3) returning id",
        [o.id, b.id, name],
      );
      factories.push(f.id);
    }
    const [asset] = await sql(
      "insert into kz_assets(org_id,brand_id,kind,name,mime,width,height,size,data) values($1,$2,'studio','Original','image/jpeg',1,1,3,$3) returning id",
      [o.id, brands[0], Buffer.from("jpg")],
    );
    const [original] = await sql(
      `insert into kz_content_items(org_id,brand_id,factory_id,kind,topic,body,status,image_id,meta) values($1,$2,$3,'post','Original','Text','published',$4,'{"crossposting":true}') returning id`,
      [o.id, brands[0], factories[0], asset.id],
    );
    await sql("update kz_assets set item_id=$1 where id=$2", [
      original.id,
      asset.id,
    ]);
    const copy = await copyCrosspost(o.id, original.id);
    const [item] = await sql(
      "select meta,updated_at::text version from kz_content_items where id=$1",
      [copy],
    );
    assert.deepEqual(item.meta.crossMedia, [asset.id]);
    await deleteCrosspost(o.id, original.id);
    assert.equal(
      (await sql("select id from kz_content_items where id=$1", [original.id]))
        .length,
      0,
    );
    assert.equal(
      (await sql("select id from kz_assets where id=$1", [asset.id])).length,
      1,
    );
    const v = await saveCrossDraft(o.id, {
      id: copy,
      factory: factories[1],
      body: "Text",
      kind: "post",
      channels: [],
      version: item.version,
      variants: {},
      mediaIds: [asset.id],
    });
    const [moved] = await sql(
      "select factory_id,brand_id,meta from kz_content_items where id=$1",
      [copy],
    );
    assert.equal(moved.factory_id, factories[1]);
    assert.equal(moved.brand_id, brands[1]);
    assert.notEqual(moved.meta.crossMedia[0], asset.id);
    const [media] = await sql(
      "select brand_id,data from kz_assets where id=$1",
      [moved.meta.crossMedia[0]],
    );
    assert.equal(media.brand_id, brands[1]);
    assert.equal(Buffer.from(media.data).toString(), "jpg");
    assert.ok(v);
    await assert.rejects(
      () => deleteCrosspost(crypto.randomUUID(), copy),
      /недоступен/,
    );
    const [channel] = await sql(
      "insert into kz_channels(org_id,brand_id,kind,title) values($1,$2,'telegram','TG') returning id",
      [o.id, brands[1]],
    );
    await sql(
      "insert into kz_publications(org_id,item_id,channel_id,status) values($1,$2,$3,'sending')",
      [o.id, copy, channel.id],
    );
    await assert.rejects(() => deleteCrosspost(o.id, copy), /завершения/);
    await sql("update kz_publications set status='queued' where item_id=$1", [
      copy,
    ]);
    await deleteCrosspost(o.id, copy);
    assert.equal(
      (await sql("select id from kz_publications where item_id=$1", [copy]))
        .length,
      0,
    );
  } finally {
    g._pool = previous;
    await db.close();
  }
});
