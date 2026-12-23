import { test } from "node:test";
import assert from "node:assert/strict";
import { telegram } from "../src/lib/publishing/telegram";
import { vk } from "../src/lib/publishing/vk";
import { cleanCrossSettings } from "../src/lib/crossposting/model";
test("Telegram media and message options use real API payloads; partial sends remain uncertain", async () => {
  const previous = globalThis.fetch;
  const hits: { method: string; body: any }[] = [];
  let fail = false;
  try {
    globalThis.fetch = async (url, o) => {
      const method = String(url).split("/").pop()!;
      const body =
        o?.body instanceof FormData ? o.body : JSON.parse(String(o?.body));
      hits.push({ method, body });
      if (fail && method === "sendMessage") throw Error("connection lost");
      return new Response(
        JSON.stringify({ ok: true, result: { message_id: hits.length } }),
      );
    };
    const settings = cleanCrossSettings({
      disableNotifications: true,
      protectContent: true,
      disablePreview: true,
    });
    await telegram.publish(
      {
        text: "Caption",
        video: { data: Buffer.from("video"), mime: "video/mp4" },
        settings,
      },
      { token: "test", target: "@test" },
    );
    assert.equal(hits[0].method, "sendVideo");
    assert.equal(hits[0].body.get("caption"), "Caption");
    assert.equal(hits[0].body.get("disable_notification"), "true");
    assert.equal(hits[0].body.get("protect_content"), "true");
    hits.length = 0;
    await telegram.publish(
      {
        text: "Animation",
        video: { data: Buffer.from("gif"), mime: "image/gif" },
      },
      { token: "test", target: "@test" },
    );
    assert.equal(hits[0].method, "sendAnimation");
    hits.length = 0;
    await telegram.publish(
      {
        text: "WebM",
        video: { data: Buffer.from("webm"), mime: "video/webm" },
      },
      { token: "test", target: "@test" },
    );
    assert.equal(hits[0].method, "sendDocument");
    hits.length = 0;
    await telegram.publish(
      { text: "Plain", settings },
      { token: "test", target: "@test" },
    );
    assert.equal(hits[0].body.link_preview_options.is_disabled, true);
    assert.equal(hits[0].body.protect_content, true);
    hits.length = 0;
    await telegram.publish(
      {
        text: "Intro",
        poll: { question: "Question", options: ["Yes", "No"], multi: true },
      },
      { token: "test", target: "@test" },
    );
    assert.deepEqual(
      hits.map((h) => h.method),
      ["sendMessage", "sendPoll"],
    );
    assert.equal(hits[1].body.allows_multiple_answers, true);
    hits.length = 0;
    fail = true;
    await assert.rejects(
      () =>
        telegram.publish(
          {
            text: "A".repeat(2000),
            video: { data: Buffer.from("mp4"), mime: "video/mp4" },
          },
          { token: "test", target: "@test" },
        ),
      (e) => !!(e as { uncertain?: boolean }).uncertain,
    );
  } finally {
    globalThis.fetch = previous;
  }
});
test("VK geolocation and first comment attach to the confirmed post; comment failure never triggers repost", async () => {
  const previous = globalThis.fetch;
  const calls: { method: string; body: URLSearchParams }[] = [];
  let failComment = false;
  try {
    globalThis.fetch = async (url, o) => {
      const method = String(url).split("/").pop()!,
        body = new URLSearchParams(String(o?.body));
      calls.push({ method, body });
      return new Response(
        JSON.stringify(
          failComment && method === "wall.createComment"
            ? { error: { error_code: 15, error_msg: "No access" } }
            : {
                response:
                  method === "wall.post" ? { post_id: 123 } : { comment_id: 9 },
              },
        ),
      );
    };
    const settings = cleanCrossSettings({
      firstComment: "First!",
      latitude: 55.7,
      longitude: 37.6,
    });
    const r = await vk.publish(
      { text: "Text", settings },
      { token: "test", target: "42" },
    );
    assert.equal(r.externalId, "123");
    assert.deepEqual(
      calls.map((c) => c.method),
      ["wall.post", "wall.createComment"],
    );
    assert.equal(calls[0].body.get("lat"), "55.7");
    assert.equal(calls[1].body.get("post_id"), "123");
    failComment = true;
    calls.length = 0;
    const warning = await vk.publish(
      { text: "Text", settings },
      { token: "test", target: "42" },
    );
    assert.ok(warning.warning?.includes("комментарий"));
    assert.equal(calls.filter((c) => c.method === "wall.post").length, 1);
  } finally {
    globalThis.fetch = previous;
  }
});
