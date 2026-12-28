import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { saveCrossDraft } from "../src/lib/crossposting-store";
import {
  planCrossDelivery,
  cancelCrossDelivery,
} from "../src/lib/crossposting/delivery";
import { cleanCrossSettings, crossChecks } from "../src/lib/crossposting/model";
import { videoMime } from "../src/lib/crossposting/media";
import { reviewPublication } from "../src/lib/publication-review";
import { publishedAnalytics } from "../src/lib/published-analytics";
import { materialHash } from "../src/lib/editorial/context";

test("crossposting settings reject incompatible platforms and dangerous links", () => {
  assert.throws(() => cleanCrossSettings({ link: "javascript:evil()" }));
  assert.throws(() => cleanCrossSettings({ latitude: 100, longitude: 10 }));
  assert.throws(() => cleanCrossSettings({ latitude: 20 }));
  assert.throws(() =>
    cleanCrossSettings({ poll: { question: "Q", options: ["One"] } }),
  );
  const p = cleanCrossSettings({
    poll: { question: "Q", options: ["Yes", "No"] },
  });
  assert.equal(
    crossChecks("Body", p, "post", 0, false, "telegram").errors.length,
    0,
  );
  assert.ok(crossChecks("Body", p, "post", 1, false, "telegram").errors.length);
  assert.ok(crossChecks("Body", p, "post", 0, false, "vk").errors.length);
  assert.ok(
    crossChecks(
      "Body",
      cleanCrossSettings({ firstComment: "Comment" }),
      "post",
      0,
      false,
      "telegram",
    ).errors.length,
  );
  for (const kind of ["vk", "max", "telegram"])
    assert.deepEqual(
      crossChecks(
        "",
        cleanCrossSettings({}),
        "post",
        0,
        true,
        kind,
        "video/mp4",
      ).errors,
      [],
    );
  assert.ok(
    crossChecks(
      "Body",
      cleanCrossSettings({}),
      "post",
      0,
      true,
      "vk",
      "image/gif",
    ).errors.length,
  );
  assert.ok(
    crossChecks(
      "Body",
      cleanCrossSettings({}),
      "post",
      0,
      true,
      "instagram",
      "video/mp4",
    ).errors.length,
  );
  assert.equal(
    crossChecks("Body", cleanCrossSettings({}), "post", 0, true, "telegram")
      .errors.length,
    0,
  );
  assert.notEqual(
    materialHash("Body", { crossposting: true, crossMedia: ["a"] }),
    materialHash("Body", { crossposting: true, crossMedia: ["b"] }),
  );
});
test("video container checks reject executable/HTML and recognize supported containers", () => {
  assert.throws(() => videoMime(Buffer.from("<html>not a video</html>")));
  assert.equal(
    videoMime(Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(20)])),
    "image/gif",
  );
  assert.equal(
    videoMime(
      Buffer.concat([
        Buffer.from([0, 0, 0, 24]),
        Buffer.from("ftypisom"),
        Buffer.alloc(20),
      ]),
    ),
    "video/mp4",
  );
  assert.equal(
    videoMime(
      Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(20)]),
    ),
    "video/webm",
  );
});
test("draft ownership, album preflight and analytics, per-channel schedules and cancellation are consistent", async () => {
  const db = await PGlite.create(),
    g = globalThis as typeof globalThis & { _pool?: unknown },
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
    const sql = async <T = Record<string, unknown>>(
      s: string,
      p: unknown[] = [],
    ) => (await db.query(s, p)).rows as T[];
    const [o] = await sql<{ id: string }>(
        "insert into kz_orgs(name) values('Crosspost') returning id",
      ),
      [other] = await sql<{ id: string }>(
        "insert into kz_orgs(name) values('Other') returning id",
      );
    const [b] = await sql<{ id: string }>(
        "insert into kz_brands(org_id,name) values($1,'Brand') returning id",
        [o.id],
      ),
      [b2] = await sql<{ id: string }>(
        "insert into kz_brands(org_id,name) values($1,'Other Brand') returning id",
        [o.id],
      );
    const [f] = await sql<{ id: string }>(
      "insert into kz_factories(org_id,brand_id,name,schedule) values($1,$2,'Factory','{\"tz\":\"Europe/Moscow\"}') returning id",
      [o.id, b.id],
    );
    const [a] = await sql<{ id: string }>(
        "insert into kz_channels(org_id,brand_id,kind,title) values($1,$2,'telegram','TG') returning id",
        [o.id, b.id],
      ),
      [c] = await sql<{ id: string }>(
        "insert into kz_channels(org_id,brand_id,kind,title) values($1,$2,'vk','VK') returning id",
        [o.id, b.id],
      );
    const photos: string[] = [];
    for (let i = 0; i < 2; i++) {
      photos.push(
        (
          await sql<{ id: string }>(
            "insert into kz_assets(org_id,brand_id,kind,name,mime,width,height,size,data) values($1,$2,'studio','Image','image/jpeg',100,100,4,$3) returning id",
            [o.id, b.id, Buffer.from("jpeg")],
          )
        )[0].id,
      );
    }
    const [foreign] = await sql<{ id: string }>(
      "insert into kz_assets(org_id,brand_id,kind,name,mime,width,height,size,data) values($1,$2,'studio','Image','image/jpeg',100,100,4,$3) returning id",
      [o.id, b2.id, Buffer.from("jpeg")],
    );
    const id = randomUUID(),
      draft = {
        id,
        factory: f.id,
        body: "My original post",
        kind: "carousel",
        channels: [a.id, c.id],
        version: "",
        variants: { telegram: "TG version" },
        mediaIds: photos,
      };
    const version = await saveCrossDraft(o.id, draft);
    const { listCrossposts } = await import("../src/lib/crossposting/list");
    const listed = await listCrossposts(o.id);
    assert.deepEqual(listed[0].targets?.map((c) => c.kind).sort(), [
      "telegram",
      "vk",
    ]);
    assert.equal(listed[0].publications.length, 0);
    await assert.rejects(
      () => saveCrossDraft(o.id, { ...draft, version, mediaIds: [foreign.id] }),
      /этому бренду/,
    );
    await assert.rejects(
      () => planCrossDelivery(other.id, id, "2099-01-01", "10:00"),
      /недоступен/,
    );
    const checks = await reviewPublication(o.id, id);
    assert.ok(
      checks.every((c) => !c.errors.length),
      JSON.stringify(checks),
    );
    const timeA = "2099-01-01T10:00:00Z";
    await saveCrossDraft(o.id, {
      ...draft,
      version,
      schedule: { [a.id]: timeA },
    });
    await planCrossDelivery(o.id, id, "2099-01-01", "10:00");
    const [planned] = await sql<{ meta: any }>(
      "select meta from kz_content_items where id=$1",
      [id],
    );
    assert.equal(planned.meta.draft, undefined);
    assert.equal(
      planned.meta.crossSchedule[a.id],
      new Date(timeA).toISOString(),
    );
    assert.equal(planned.meta.crossSchedule[c.id], "2099-01-01T07:00:00.000Z");
    assert.equal(planned.meta.publishAt, "2099-01-01T07:00:00.000Z");
    await assert.rejects(
      () => planCrossDelivery(o.id, id, "2099-01-01", "10:00"),
      /уже отправлен/,
    );
    await cancelCrossDelivery(o.id, id);
    const [cancelled] = await sql<{ meta: any; version: string }>(
      "select meta,updated_at::text version from kz_content_items where id=$1",
      [id],
    );
    assert.equal(cancelled.meta.draft, true);
    assert.equal(cancelled.meta.publishAt, undefined);
    await assert.rejects(
      () => planCrossDelivery(o.id, id, "2000-01-01", "10:00"),
      /прошло/,
    );
    const [pub] = await sql<{ id: string }>(
      "insert into kz_publications(org_id,item_id,channel_id,status,published_at,external_url) values($1,$2,$3,'published',now(),'https://t.me/example/1') returning id",
      [o.id, id, a.id],
    );
    await assert.rejects(() => cancelCrossDelivery(o.id, id), /началась/);
    const rows = await publishedAnalytics(o.id, {}, pub.id);
    assert.deepEqual(rows[0].assets, photos);
    assert.equal((await publishedAnalytics(other.id, {}, pub.id)).length, 0);
  } finally {
    g._pool = old;
    await db.close();
  }
});
test("publication worker respects each channel time and album order", async () => {
  const db = await PGlite.create(),
    g = globalThis as typeof globalThis & { _pool?: unknown },
    old = g._pool,
    previous = globalThis.fetch;
  try {
    await db.exec(
      await readFile(
        new URL("../db/adminer-schema.sql", import.meta.url),
        "utf8",
      ),
    );
    let tail = Promise.resolve();
    const connect = async () => {
      const p = tail;
      let release!: () => void;
      tail = new Promise<void>((r) => (release = r));
      await p;
      return { query: db.query.bind(db), release };
    };
    g._pool = {
      connect,
      async query(s: string, p: unknown[] = []) {
        const c = await connect();
        try {
          return await c.query(s, p);
        } finally {
          c.release();
        }
      },
    };
    const sql = async <T = Record<string, unknown>>(
      s: string,
      p: unknown[] = [],
    ) => (await db.query(s, p)).rows as T[];
    const [o] = await sql<{ id: string }>(
        "insert into kz_orgs(name) values('Queue') returning id",
      ),
      [b] = await sql<{ id: string }>(
        "insert into kz_brands(org_id,name) values($1,'Brand') returning id",
        [o.id],
      );
    const { seal } = await import("../src/lib/crypto");
    const cs: string[] = [];
    for (const title of ["Due", "Future"])
      cs.push(
        (
          await sql<{ id: string }>(
            "insert into kz_channels(org_id,brand_id,kind,title,credentials) values($1,$2,'telegram',$3,$4::jsonb) returning id",
            [
              o.id,
              b.id,
              title,
              JSON.stringify(seal({ token: "test", target: `@${title}` })),
            ],
          )
        )[0].id,
      );
    const assets: string[] = [];
    for (const text of ["first-image", "second-image"])
      assets.push(
        (
          await sql<{ id: string }>(
            "insert into kz_assets(org_id,brand_id,kind,name,mime,width,height,size,data) values($1,$2,'studio','Image','image/jpeg',1,1,20,$3) returning id",
            [o.id, b.id, Buffer.from(text)],
          )
        )[0].id,
      );
    const [i] = await sql<{ id: string }>(
      "insert into kz_content_items(org_id,brand_id,kind,topic,body,status,meta) values($1,$2,'post','Album','Caption','scheduled',$3::jsonb) returning id",
      [
        o.id,
        b.id,
        JSON.stringify({
          crossposting: true,
          editorial: { status: "needs_review", bodyHash: "old-text" },
          editorialNeedsReview: true,
          channelIds: cs,
          crossMedia: assets,
          crossSchedule: {
            [cs[0]]: "2000-01-01T00:00:00Z",
            [cs[1]]: "2099-01-01T00:00:00Z",
          },
        }),
      ],
    );
    await sql("update kz_orgs set unlimited=true where id=$1", [o.id]);
    const { enqueue } = await import("../src/lib/pipeline");
    const queued = await enqueue(o.id, i.id);
    assert.equal(queued.ok, true, JSON.stringify(queued));
    const calls: { method: string; chat: string; photos: string[] }[] = [];
    globalThis.fetch = async (url, o) => {
      const f = o!.body as FormData;
      calls.push({
        method: String(url).split("/").pop()!,
        chat: String(f.get("chat_id")),
        photos: await Promise.all(
          ["p0", "p1"].map(async (k) =>
            Buffer.from(await (f.get(k) as Blob).arrayBuffer()).toString(),
          ),
        ),
      });
      return new Response(
        JSON.stringify({
          ok: true,
          result: [{ message_id: 12 }, { message_id: 13 }],
        }),
      );
    };
    const { processQueue } = await import("../src/lib/pipeline");
    const r = await processQueue(10, i.id);
    assert.equal(r.sent, 1);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].chat, "@Due");
    assert.deepEqual(calls[0].photos, ["first-image", "second-image"]);
    const pubs = await sql<{ status: string; channel_id: string }>(
      "select status,channel_id from kz_publications where item_id=$1",
      [i.id],
    );
    assert.equal(pubs.find((p) => p.channel_id === cs[1])!.status, "queued");
    await sql("select 1");
  } finally {
    globalThis.fetch = previous;
    g._pool = old;
    await db.close();
  }
});
