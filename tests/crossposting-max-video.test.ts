import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { max } from "../src/lib/publishing/max";
import { PublishError } from "../src/lib/publishing/types";

test("MAX video upload protocol, processing readiness, captions and uncertain sends", async (t) => {
  let scenario = "success",
    base = "",
    uploads = 0,
    messages: Record<string, any>[] = [],
    files: { field: string; name: string; mime: string }[] = [],
    types: string[] = [];
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const bytes = Buffer.concat(chunks);
    const url = new URL(req.url!, base);
    const send = (body: unknown, status = 200) => {
      res.statusCode = status;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(body));
    };
    if (url.pathname === "/uploads") {
      types.push(url.searchParams.get("type")!);
      uploads++;
      return send({ url: base + "/upload-file", token: "slot-video-token" });
    }
    if (url.pathname === "/upload-file") {
      const form = await new Request(base + "/upload-file", {
        method: "POST",
        headers: { "content-type": String(req.headers["content-type"]) },
        body: bytes,
      }).formData();
      for (const [field, file] of form)
        if (typeof file !== "string")
          files.push({ field, name: file.name, mime: file.type });
      if (scenario === "upload-fail")
        return send({ error: "unavailable" }, 503);
      if (scenario === "fake-success") {
        res.end("<html>Error</html>");
        return;
      }
      if (types.at(-1) === "image")
        return send({ photos: { p: { token: "image-token" } } });
      res.end(
        scenario === "xml-declaration"
          ? '<?xml version="1.0"?><retval> 1 </retval>'
          : "<retval>1</retval>",
      );
      return;
    }
    if (url.pathname === "/messages") {
      const body = JSON.parse(bytes.toString());
      messages.push(body);
      if (scenario === "send-lost") {
        req.socket.destroy();
        return;
      }
      if (
        scenario === "still-not-ready" ||
        (scenario === "not-ready" && messages.length === 1)
      )
        return send(
          {
            code: "attachment.not.ready",
            message: "Attachment is still processing",
          },
          400,
        );
      if (scenario === "partial" && messages.length > 1) {
        req.socket.destroy();
        return;
      }
      if (scenario === "no-mid") return send({ message: { body: {} } });
      return send({ message: { body: { mid: "mid-" + messages.length } } });
    }
    send({ error: "unexpected" }, 400);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const previous = process.env.MAX_API_BASE;
  process.env.MAX_API_BASE = base;
  const reset = (next: string) => {
    scenario = next;
    uploads = 0;
    messages = [];
    files = [];
    types = [];
  };
  const publish = (mime = "video/mp4", text = "Caption") =>
    max.publish(
      { text, video: { data: Buffer.from("binary-video"), mime } },
      { token: "bot-token", target: "42" },
    );
  try {
    await t.test(
      "uses type=video, multipart data and slot token after XML success",
      async () => {
        reset("success");
        assert.equal((await publish()).externalId, "mid-1");
        assert.deepEqual(types, ["video"]);
        assert.deepEqual(files, [
          { field: "data", name: "video-1.mp4", mime: "video/mp4" },
        ]);
        assert.equal(messages[0].text, "Caption");
        assert.deepEqual(messages[0].attachments, [
          { type: "video", payload: { token: "slot-video-token" } },
        ]);
      },
    );
    await t.test("accepts XML declaration from the upload server", async () => {
      reset("xml-declaration");
      await publish();
      assert.equal(messages.length, 1);
    });
    await t.test("WebM and video without caption are supported", async () => {
      reset("success");
      await publish("video/webm", "");
      assert.equal(files[0].name, "video-1.webm");
      assert.equal(messages[0].text, "");
    });
    await t.test("GIF stays an image animation", async () => {
      reset("success");
      await publish("image/gif");
      assert.deepEqual(types, ["image"]);
      assert.equal(messages[0].attachments[0].type, "image");
      assert.equal(messages[0].attachments[0].payload.token, "image-token");
    });
    await t.test(
      "not-ready retries only the message with the same uploaded token",
      async () => {
        reset("not-ready");
        await publish();
        assert.equal(uploads, 1);
        assert.equal(messages.length, 2);
        assert.deepEqual(messages[0], messages[1]);
      },
    );
    await t.test(
      "processing deadline returns a retryable failure without confirming a sent post",
      async () => {
        reset("still-not-ready");
        await assert.rejects(
          publish(),
          (e) => e instanceof PublishError && e.retryable && !e.uncertain,
        );
        assert.equal(messages.length, 6);
        assert.equal(uploads, 1);
      },
    );
    for (const name of ["upload-fail", "fake-success"])
      await t.test(`${name} never publishes without the video`, async () => {
        reset(name);
        await assert.rejects(
          publish(),
          (e) => e instanceof PublishError && e.retryable,
        );
        assert.equal(messages.length, 0);
      });
    for (const name of ["send-lost", "no-mid"])
      await t.test(`${name} stays uncertain without replay`, async () => {
        reset(name);
        await assert.rejects(
          publish(),
          (e) => e instanceof PublishError && e.uncertain && !e.retryable,
        );
        assert.equal(messages.length, 1);
      });
    await t.test(
      "long captions attach video only to the first message",
      async () => {
        reset("success");
        await publish("video/mp4", "a".repeat(5000));
        assert.equal(messages.length, 2);
        assert.ok(messages[0].attachments);
        assert.equal(messages[1].attachments, undefined);
      },
    );
    await t.test(
      "partially sent captions cannot replay the whole post",
      async () => {
        reset("partial");
        await assert.rejects(
          publish("video/mp4", "a".repeat(5000)),
          (e) => e instanceof PublishError && e.uncertain && !e.retryable,
        );
        assert.equal(messages.length, 2);
      },
    );
  } finally {
    if (previous === undefined) delete process.env.MAX_API_BASE;
    else process.env.MAX_API_BASE = previous;
    server.closeAllConnections();
    await new Promise<void>((r, e) =>
      server.close((err) => (err ? e(err) : r())),
    );
  }
});
