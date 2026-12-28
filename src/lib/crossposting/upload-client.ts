/** Raw uploads avoid the multipart/server-action limit and persist each attachment before continuing. */
export async function uploadCrossFiles(
  files: File[],
  options: {
    save: () => Promise<string>;
    attach: (asset: { id: string; mime: string }) => void;
    fetch?: typeof fetch;
  },
) {
  const request = options.fetch || fetch;
  const id = await options.save();
  for (const file of files) {
    const motion =
      file.type.startsWith("video/") ||
      file.type === "image/gif" ||
      /\.(mp4|webm|gif)$/i.test(file.name);
    const limit = motion ? 20 : 4;
    if (file.size > limit * 1024 * 1024)
      throw Error(`Максимум ${limit} МБ: ${file.name}`);
    const response = await request(
      `/api/crossposting/media?item=${encodeURIComponent(id)}`,
      {
        method: "POST",
        headers: {
          "Content-Type": file.type || "application/octet-stream",
          "X-File-Name": encodeURIComponent(file.name),
        },
        body: file,
      },
    );
    const result = await response
      .json()
      .catch(() => ({ error: "Не удалось загрузить файл. Повторите попытку" }));
    if (!response.ok) throw Error(result.error || "Не удалось загрузить файл");
    if (typeof result.id !== "string" || typeof result.mime !== "string")
      throw Error("Сервер не подтвердил загрузку файла");
    options.attach(result);
    await options.save();
  }
}
