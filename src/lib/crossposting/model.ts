import { z } from "zod";
import { checkPublication } from "../publishing/preflight";
export const CrossSettings = z.object({
  notifyPublished: z.boolean().optional(),
  link: z.string().max(2000).default(""),
  source: z.string().max(2000).default(""),
  firstComment: z.string().max(4000).default(""),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  disableNotifications: z.boolean().default(false),
  protectContent: z.boolean().default(false),
  disablePreview: z.boolean().default(false),
  poll: z
    .object({
      question: z.string().min(1).max(300),
      options: z.array(z.string().min(1).max(100)).min(2).max(10),
      multi: z.boolean().optional(),
    })
    .optional(),
});
export type CrossSettingsType = z.infer<typeof CrossSettings>;
export const MEDIA_KINDS = [
  "vk",
  "telegram",
  "max",
  "ok",
  "discord",
  "instagram",
  "facebook",
  "threads",
  "pinterest",
  "webhook",
  "telegraph",
] as const;
export function cleanCrossSettings(raw: unknown) {
  const result = CrossSettings.parse(raw || {});
  for (const field of ["link", "source"] as const) {
    if (result[field]) {
      const u = new URL(result[field]);
      if (!["http:", "https:"].includes(u.protocol))
        throw Error("Ссылки должны начинаться с https:// или http://");
    }
  }
  if ((result.latitude === undefined) !== (result.longitude === undefined))
    throw Error("Укажите обе координаты");
  return result;
}
export function crossText(body: string, settings: CrossSettingsType) {
  return [
    body,
    settings.link,
    settings.source ? `Источник: ${settings.source}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
export function crossChecks(
  body: string,
  settings: CrossSettingsType,
  kind: string,
  media: number,
  video: boolean,
  platform: string,
  videoMime?: string | null,
) {
  const result = checkPublication(
    {
      text: crossText(body, settings),
      kind,
      images: media,
      availableImages: media,
      video,
    },
    platform,
  );
  if (platform === "vk" && body.length > 15000)
    result.errors.push("VK: текст длиннее 15 000 символов");
  if (
    (settings.disableNotifications ||
      settings.protectContent ||
      settings.disablePreview) &&
    platform !== "telegram"
  )
    result.errors.push(
      "Параметры тишины, защиты и превью поддерживаются только Telegram",
    );
  if (settings.firstComment && platform !== "vk")
    result.errors.push("Первый комментарий доступен только для VK");
  if (settings.latitude !== undefined && platform !== "vk")
    result.errors.push("Геометка доступна только для VK");
  if (settings.poll && platform !== "telegram")
    result.errors.push("Встроенный опрос доступен только для Telegram");
  if (settings.poll && (media || video))
    result.errors.push(
      "Опрос отправляется без фото и видео: уберите вложения или опрос",
    );
  if (video && !["telegram", "vk", "max"].includes(platform))
    result.errors.push(
      "Публикация видео доступна для Telegram, ВКонтакте и MAX",
    );
  if (
    video &&
    videoMime &&
    platform === "vk" &&
    !["video/mp4", "video/webm"].includes(videoMime)
  )
    result.errors.push(
      "Для видео ВКонтакте используйте MP4 или WebM. GIF можно отправить в Telegram или MAX",
    );
  if (
    video &&
    videoMime &&
    platform === "max" &&
    !["video/mp4", "video/webm", "image/gif"].includes(videoMime)
  )
    result.errors.push("Для MAX используйте MP4, WebM или GIF");
  if (video && media)
    result.errors.push("Выберите видео или изображения для одной публикации");
  return result;
}
export interface AiCard {
  text?: string;
  created?: string;
  id: string;
  name: string;
  prompt: string;
  favorite?: boolean;
}
