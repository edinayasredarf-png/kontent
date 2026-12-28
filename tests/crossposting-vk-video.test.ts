import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { vk } from "../src/lib/publishing/vk";
import { PublishError } from "../src/lib/publishing/types";

test("VK video uploads, owner context, error handling and confirmed wall attachment", async (t) => {
  let scenario = "success";
  const calls: { method: string; params: URLSearchParams }[] = [];
  const files: { field: string; name: string; mime: string; data: string }[] =
    [];
  let base = "";
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const data = Buffer.concat(chunks);
    const send = (body: unknown, status = 200) => {
      res.statusCode = status;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(body));
    };
    if (req.url === "/upload") {
      const form = await new Request(base + "/upload", {
        method: "POST",
        headers: { "content-type": String(req.headers["content-type"]) },
        body: data,
      }).formData();
      for (const [field, file] of form)
        if (typeof file !== "string")
          files.push({
            field,
            name: file.name,
            mime: file.type,
            data: await file.text(),
          });
      if (scenario === "upload-fail")
        return send({ error: "server unavailable" }, 503);
      return send({ owner_id: -42, video_id: scenario === "wrong-id" ? 8 : 7 });
    }
    const method = req.url!.split("/").pop()!,
      params = new URLSearchParams(data.toString());
    calls.push({ method, params });
    if (method === "video.save") {
      if (scenario === "denied")
        return send({
          error: { error_code: 27, error_msg: "Group authorization failed" },
        });
      return send({
        response: {
          upload_url: base + "/upload",
          owner_id: -42,
          video_id: 7,
          access_key: "video-access",
        },
      });
    }
    if (method === "wall.post") {
      if (scenario === "send-lost") {
        req.socket.destroy();
        return;
      }
      return send({ response: { post_id: 91 } });
    }
    if (method === "wall.getById") {
      if (scenario === "read-fail")
        return send({ error: { error_code: 15, error_msg: "Access denied" } });
      return send({
        response: {
          items: [
            {
              attachments: scenario.startsWith("missing")
                ? []
                : [{ type: "video", video: { owner_id: -42, id: 7 } }],
            },
          ],
        },
      });
    }
    if (method === "wall.delete")
      return scenario === "missing-delete-fail"
        ? send({ error: { error_code: 15, error_msg: "Denied" } })
        : send({ response: 1 });
    send({ error: { error_code: 100, error_msg: "Unexpected call" } });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const previous = process.env.VK_API_BASE;
  process.env.VK_API_BASE = base;
  const credentials = {
    token: "group-token",
    photoToken: "user-token",
    target: "42",
  };
  const publish = (mime = "video/mp4", text = "Caption") =>
    vk.publish(
      { text, video: { data: Buffer.from("binary-video"), mime } },
      credentials,
    );
  const reset = (next: string) => {
    scenario = next;
    calls.length = 0;
    files.length = 0;
  };
  try {
    await t.test(
      "posts MP4 only after binary upload, retains access key and verifies with same user token",
      async () => {
        reset("success");
        const result = await publish();
        assert.equal(result.url, "https://vk.com/wall-42_91");
        assert.deepEqual(
          calls.map((c) => c.method),
          ["video.save", "wall.post", "wall.getById"],
        );
        assert.ok(
          calls.every((c) => c.params.get("access_token") === "user-token"),
        );
        assert.equal(calls[0].params.get("group_id"), "42");
        assert.equal(calls[0].params.get("wallpost"), "0");
        assert.equal(
          calls[1].params.get("attachments"),
          "video-42_7_video-access",
        );
        assert.equal(calls[1].params.get("message"), "Caption");
        assert.deepEqual(files, [
          {
            field: "video_file",
            name: "video.mp4",
            mime: "video/mp4",
            data: "binary-video",
          },
        ]);
      },
    );
    await t.test("sends WebM without requiring a caption", async () => {
      reset("success");
      await publish("video/webm", "");
      assert.equal(files[0].name, "video.webm");
      assert.equal(calls[1].params.get("message"), "");
    });
    await t.test(
      "explains missing video permission before creating a wall post",
      async () => {
        reset("denied");
        await assert.rejects(publish(), /video и wall/);
        assert.deepEqual(
          calls.map((c) => c.method),
          ["video.save"],
        );
        assert.equal(files.length, 0);
      },
    );
    for (const name of ["upload-fail", "wrong-id"])
      await t.test(`${name} never posts text without video`, async () => {
        reset(name);
        await assert.rejects(
          publish(),
          (e) =>
            e instanceof PublishError &&
            e.retryable === (name === "upload-fail") &&
            !e.uncertain,
        );
        assert.deepEqual(
          calls.map((c) => c.method),
          ["video.save"],
        );
      });
    for (const name of ["send-lost", "read-fail"])
      await t.test(
        `${name} stays uncertain and does not repeat the wall post`,
        async () => {
          reset(name);
          await assert.rejects(
            publish(),
            (e) => e instanceof PublishError && e.uncertain && !e.retryable,
          );
          assert.equal(calls.filter((c) => c.method === "wall.post").length, 1);
          assert.equal(
            calls.some((c) => c.method === "wall.delete"),
            false,
          );
        },
      );
    await t.test(
      "removes a confirmed post missing its video and reports failure",
      async () => {
        reset("missing");
        await assert.rejects(publish(), /не прикрепил видео/);
        assert.equal(
          calls.filter((c) => c.method === "wall.getById").length,
          3,
        );
        assert.equal(calls.filter((c) => c.method === "wall.delete").length, 1);
      },
    );
    await t.test(
      "failed cleanup cannot silently retry the publication",
      async () => {
        reset("missing-delete-fail");
        await assert.rejects(
          publish(),
          (e) => e instanceof PublishError && e.uncertain && !e.retryable,
        );
        assert.equal(calls.filter((c) => c.method === "wall.post").length, 1);
      },
    );
    await t.test(
      "unsupported animation is rejected without sending any request",
      async () => {
        reset("success");
        await assert.rejects(publish("image/gif"), /MP4 или WebM/);
        assert.equal(calls.length, 0);
      },
    );
  } finally {
    if (previous === undefined) delete process.env.VK_API_BASE;
    else process.env.VK_API_BASE = previous;
    server.closeAllConnections();
    await new Promise<void>((r, e) =>
      server.close((err) => (err ? e(err) : r())),
    );
  }
});
