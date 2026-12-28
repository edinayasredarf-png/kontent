export function videoMime(data: Buffer): string {
  if (data.length < 16) throw Error("Файл повреждён");
  if (
    data.subarray(0, 6).toString() === "GIF87a" ||
    data.subarray(0, 6).toString() === "GIF89a"
  )
    return "image/gif";
  if (data.subarray(4, 8).toString() === "ftyp") return "video/mp4";
  if (data.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])))
    return "video/webm";
  throw Error("Допустимы MP4, WebM или GIF");
}

/** Inspect bytes rather than trusting browser MIME, which can be empty or incorrect. */
export async function processCrossUpload(data: Buffer) {
  const motion =
    data.subarray(0, 3).toString() === "GIF" ||
    data.subarray(4, 8).toString() === "ftyp" ||
    data.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  if (data.length > (motion ? 20 : 4) * 1024 * 1024)
    throw Error(motion ? "Максимум 20 МБ" : "Максимум 4 МБ");
  if (motion) return { data, mime: videoMime(data), width: 0, height: 0 };
  const { processImage } = await import("../assets");
  return processImage(data, "studio");
}
