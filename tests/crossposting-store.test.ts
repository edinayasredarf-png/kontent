import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { saveCrossDraft } from "../src/lib/crossposting-store";
test("crossposting drafts save without channels, preserve context and reject stale edits and foreign channels", async () => {
  const db = await PGlite.create();
  const g = globalThis as typeof globalThis & { _pool?: unknown },
    old = g._pool;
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
    const {
      rows: [o],
    } = await db.query<{ id: string }>(
      "insert into kz_orgs(name) values('Crosspost') returning id",
    );
    const {
      rows: [b],
    } = await db.query<{ id: string }>(
      "insert into kz_brands(org_id,name) values($1,'Brand') returning id",
      [o.id],
    );
    const {
      rows: [f],
    } = await db.query<{ id: string }>(
      "insert into kz_factories(org_id,brand_id,name) values($1,$2,'Factory') returning id",
      [o.id, b.id],
    );
    const d = {
      id: randomUUID(),
      factory: f.id,
      body: "My text",
      kind: "post",
      channels: [],
      version: "",
      variants: { telegram: "TG text" },
    };
    const v = await saveCrossDraft(o.id, d);
    assert.ok(v);
    await assert.rejects(() => saveCrossDraft(o.id, d), /изменился/);
    d.version = v;
    await db.query(
      'update kz_content_items set meta=meta||\'{"editorialPending":true,"source":{"body":"Full source"}}\'::jsonb where id=$1',
      [d.id],
    );
    await saveCrossDraft(o.id, { ...d, body: "Updated" });
    const {
      rows: [r],
    } = await db.query<{ meta: any }>(
      "select meta from kz_content_items where id=$1",
      [d.id],
    );
    assert.equal(r.meta.source.body, "Full source");
    assert.equal(r.meta.editorialPending, false);
    assert.equal(r.meta.variants.telegram, "TG text");
    await assert.rejects(
      () => saveCrossDraft(o.id, { ...d, channels: [randomUUID()] }),
      /Каналы/,
    );
    await db.query(
      "update kz_content_items set meta=meta-'draft' where id=$1",
      [d.id],
    );
    await assert.rejects(() => saveCrossDraft(o.id, d), /недоступен/);
  } finally {
    g._pool = old;
    await db.close();
  }
});
