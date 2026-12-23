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
