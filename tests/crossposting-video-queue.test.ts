import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { saveCrossDraft } from "../src/lib/crossposting-store";
import { planCrossDelivery } from "../src/lib/crossposting/delivery";
import { reviewPublication } from "../src/lib/publication-review";
import { seal } from "../src/lib/crypto";

test("one saved video survives planning and the durable queue publishes it to VK, MAX and Telegram", async () => {
  const db = await PGlite.create();
  const g = globalThis as typeof globalThis & { _pool?: unknown },
    previous = g._pool;
  const keys = ["VK_API_BASE", "MAX_API_BASE", "TELEGRAM_API_BASE"] as const,
    env = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  let base = "";
  const uploaded: string[] = [],
    sent: string[] = [];
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const data = Buffer.concat(chunks);
    const url = new URL(req.url!, base);
    const respond = (body: unknown) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(body));
    };
    if (
      ["/vk-upload", "/max-upload", "/bottg-test/sendVideo"].includes(
        url.pathname,
      )
    ) {
      const form = await new Request(base + url.pathname, {
        method: "POST",
        headers: { "content-type": String(req.headers["content-type"]) },
        body: data,
      }).formData();
      const field =
        url.pathname === "/vk-upload"
          ? "video_file"
          : url.pathname === "/max-upload"
            ? "data"
            : "video";
      const file = form.get(field) as File;
      assert.equal(await file.text(), "one-shared-video");
      uploaded.push(url.pathname);
      if (url.pathname === "/max-upload") {
        res.end("<retval>1</retval>");
        return;
      }
      if (url.pathname === "/vk-upload")
        return respond({ owner_id: -42, video_id: 7 });
      sent.push("telegram");
      return respond({ ok: true, result: { message_id: 11 } });
    }
    if (url.pathname === "/uploads") {
      assert.equal(url.searchParams.get("type"), "video");
      return respond({ url: base + "/max-upload", token: "max-video" });
    }
    if (url.pathname === "/messages") {
      assert.equal(JSON.parse(data.toString()).attachments[0].type, "video");
      sent.push("max");
      return respond({ message: { body: { mid: "max-mid" } } });
    }
    const p = new URLSearchParams(data.toString());
    if (url.pathname === "/method/video.get")
      return respond({
        error: { error_code: 7, error_msg: "Permission to video denied" },
      });
    if (url.pathname === "/method/video.save")
      return respond({
        response: {
          upload_url: base + "/vk-upload",
          owner_id: -42,
          video_id: 7,
        },
      });
    if (url.pathname === "/method/wall.post") {
      assert.equal(p.get("attachments"), "video-42_7");
      sent.push("vk");
      return respond({ response: { post_id: 91 } });
    }
    if (url.pathname === "/method/wall.getById")
      return respond({
        response: {
          items: [
            {
              attachments: [{ type: "video", video: { owner_id: -42, id: 7 } }],
            },
          ],
        },
      });
    res.statusCode = 400;
    respond({ error: "unexpected route" });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  for (const k of keys) process.env[k] = base;
  try {
    await db.exec(
      await readFile(
        new URL("../db/adminer-schema.sql", import.meta.url),
        "utf8",
      ),
    );
    const query = (s: string, p: unknown[] = []) => db.query(s, p);
    g._pool = { query, connect: async () => ({ query, release() {} }) };
    const sql = async (s: string, p: unknown[] = []) =>
      (await db.query<any>(s, p)).rows;
    const [org] = await sql(
      "insert into kz_orgs(name,unlimited) values('Video Queue',true) returning id",
    );
    const [brand] = await sql(
      "insert into kz_brands(org_id,name) values($1,'Video Brand') returning id",
      [org.id],
    );
    const [factory] = await sql(
      "insert into kz_factories(org_id,brand_id,name) values($1,$2,'Video Factory') returning id",
      [org.id, brand.id],
    );
    const channels: string[] = [];
    for (const [kind, c] of [
      ["vk", { token: "group-key", photoToken: "user-key", target: "42" }],
      ["max", { token: "max-test", target: "42" }],
      ["telegram", { token: "tg-test", target: "@Test" }],
    ] as const) {
      const [ch] = await sql(
        "insert into kz_channels(org_id,brand_id,kind,title,credentials) values($1,$2,$3,$3,$4::jsonb) returning id",
        [org.id, brand.id, kind, JSON.stringify(seal(c))],
      );
      channels.push(ch.id);
    }
    const [asset] = await sql(
      "insert into kz_assets(org_id,brand_id,kind,name,mime,width,height,size,data) values($1,$2,'studio','Video','video/mp4',0,0,16,$3) returning id",
      [org.id, brand.id, Buffer.from("one-shared-video")],
    );
    const item = randomUUID();
    await saveCrossDraft(org.id, {
      id: item,
      factory: factory.id,
      body: "",
      kind: "post",
      channels,
      version: "",
      variants: {},
      videoId: asset.id,
      videoMime: "video/mp4",
      settings: {
        link: "",
        source: "",
        firstComment: "",
        disableNotifications: false,
        protectContent: false,
        disablePreview: false,
        notifyPublished: false,
      },
    });
    assert.ok(
      (await reviewPublication(org.id, item)).every((c) => !c.errors.length),
    );
    await planCrossDelivery(org.id, item, "", "", true);
    const { enqueue, processQueue } = await import("../src/lib/pipeline");
    assert.equal((await enqueue(org.id, item)).ok, true);
    const result = await processQueue(10, item);
    assert.deepEqual(result, { sent: 3, failed: 0, retried: 0 });
    assert.deepEqual(sent.sort(), ["max", "telegram", "vk"]);
    assert.equal(uploaded.length, 3);
    const pubs = await sql(
      "select status,external_id from kz_publications where item_id=$1",
      [item],
    );
    assert.equal(pubs.length, 3);
    assert.ok(pubs.every((p) => p.status === "published" && p.external_id));
    assert.equal(
      (await sql("select status from kz_content_items where id=$1", [item]))[0]
        .status,
      "published",
    );
    const [vkChannel] = await sql(
      "select id from kz_channels where org_id=$1 and kind='vk'",
      [org.id],
    );
    await sql("update kz_channels set credentials=$2::jsonb where id=$1", [
      vkChannel.id,
      JSON.stringify(
        seal({
          oauth: "vk",
          token: "denied",
          photoToken: "denied",
          target: "42",
          expiresAt: String(Date.now() + 3600000),
        }),
      ),
    ]);
    const deniedItem = randomUUID();
    await saveCrossDraft(org.id, {
      id: deniedItem,
      factory: factory.id,
      body: "Caption",
      kind: "post",
      channels: [vkChannel.id],
      version: "",
      variants: {},
      videoId: asset.id,
      videoMime: "video/mp4",
    });
    await planCrossDelivery(org.id, deniedItem, "", "", true);
    assert.equal((await enqueue(org.id, deniedItem)).ok, true);
    const deniedResult = await processQueue(1, deniedItem);
    assert.deepEqual(deniedResult, { sent: 0, failed: 1, retried: 0 });
    const [failure] = await sql(
      "select status,error from kz_publications where item_id=$1",
      [deniedItem],
    );
    assert.equal(failure.status, "failed");
    assert.match(failure.error, /video и wall/);
    assert.equal(sent.length, 3);
    assert.equal(uploaded.length, 3);
    await sql("select 1");
  } finally {
    g._pool = previous;
    for (const k of keys) {
      if (env[k] === undefined) delete process.env[k];
      else process.env[k] = env[k];
    }
    server.closeAllConnections();
    await new Promise<void>((r, e) =>
      server.close((err) => (err ? e(err) : r())),
    );
    await db.close();
  }
});
