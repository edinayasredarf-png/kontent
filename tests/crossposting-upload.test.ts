import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { processCrossUpload } from "../src/lib/crossposting/media";
import { cleanCrossSettings } from "../src/lib/crossposting/model";
test("posting uploads accept JPEG, PNG, WebP by bytes, including full 4 MiB image without multipart overhead", async () => {
  for (const format of ["jpeg", "png", "webp"] as const) {
    const original = await sharp({
      create: { width: 8, height: 8, channels: 3, background: "#0070f0" },
    })
      [format]()
      .toBuffer();
    const input =
      format === "jpeg"
        ? Buffer.concat([
            original,
            Buffer.alloc(4 * 1024 * 1024 - original.length),
          ])
        : original;
    const result = await processCrossUpload(input);
    assert.equal(result.mime, "image/jpeg");
    assert.equal(result.width, 8);
    assert.ok(result.data.length > 0);
  }
  await assert.rejects(
    () => processCrossUpload(Buffer.alloc(4 * 1024 * 1024 + 1)),
    /4 МБ/,
  );
  await assert.rejects(() => processCrossUpload(Buffer.from("not an image")));
});
test("posting motion files detected by signature, size limited, notification switch survives cleaning", async () => {
  for (const [magic, mime] of [
    [Buffer.from("GIF89a" + "0".repeat(20)), "image/gif"],
    [Buffer.from("0000ftypisom" + "0".repeat(20)), "video/mp4"],
    [
      Buffer.from([0x1a, 0x45, 0xdf, 0xa3, ...new Array(20).fill(0)]),
      "video/webm",
    ],
  ] as const) {
    const result = await processCrossUpload(magic);
    assert.equal(result.mime, mime);
    assert.deepEqual(result.data, magic);
  }
  await assert.rejects(
    () =>
      processCrossUpload(
        Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(20 * 1024 * 1024)]),
      ),
    /20 МБ/,
  );
  assert.equal(
    cleanCrossSettings({ notifyPublished: false }).notifyPublished,
    false,
  );
});
import { uploadCrossFiles } from "../src/lib/crossposting/upload-client";
import { crossChecks } from "../src/lib/crossposting/model";
test("client uploads raw files and saves each attachment before returning or reporting a later failure", async () => {
  const events: string[] = [];
  const files = [
    new File(["jpeg"], "Фото.jpg", { type: "image/jpeg" }),
    new File(["jpeg"], "Второе.jpg", { type: "image/jpeg" }),
  ];
  let n = 0;
  const request: typeof fetch = async (_url, init) => {
    assert.ok(init?.body instanceof File);
    assert.equal(
      (init?.headers as Record<string, string>)["Content-Type"],
      "image/jpeg",
    );
    events.push("upload");
    n++;
    return new Response(
      JSON.stringify(
        n === 1
          ? { id: "asset1", mime: "image/jpeg" }
          : { error: "quota exceeded" },
      ),
      { status: n === 1 ? 200 : 400 },
    );
  };
  await assert.rejects(
    () =>
      uploadCrossFiles(files, {
        save: async () => {
          events.push("save");
          return "draft1";
        },
        attach: (a) => events.push(a.id),
        fetch: request,
      }),
    /quota exceeded/,
  );
  assert.deepEqual(events, ["save", "upload", "asset1", "save", "upload"]);
  const errors = crossChecks(
    "",
    cleanCrossSettings({}),
    "post",
    0,
    true,
    "telegram",
  ).errors;
  assert.deepEqual(errors, []);
});
