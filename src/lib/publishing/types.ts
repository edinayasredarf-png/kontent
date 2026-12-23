export interface Article { title: string; description: string; slug: string; keywords: string[]; html: string }
export interface Img { data: Buffer; mime: string }
/** images — слайды карусели по порядку; image — одиночная картинка поста. */
export interface Poll { question: string; options: string[]; multi?: boolean }
export interface PublishInput { settings?:import("../crossposting/model").CrossSettingsType;video?:Img; text: string; publicationId?: string; imageUrls?: string[]; image?: Img; /** Публичная подписанная ссылка на ту же картинку (если задан APP_URL). */ imageUrl?: string; images?: Img[]; article?: Article; /** Опрос: Telegram публикует встроенным опросом, остальные площадки получают его уже в тексте. */ poll?: Poll }
/** warning — публикация прошла, но есть замечание. Картинка к посту в замечания не входит: если её не удалось прикрепить, пост не публикуется (PublishError). */
export interface PublishOutput { externalId: string; url: string | null; warning?: string }

/** retryable=true — временный сбой (лимиты, 5xx, сеть): воркер повторит позже. */
export class PublishError extends Error {
  constructor(message: string, public retryable = false, public uncertain = false) { super(message); }
}

export interface Provider {
  kind: "telegram" | "vk" | "wordpress" | "webhook" | "max" | import("./catalog").DirectKind | import("./catalog").ConnectorKind;
  /** Проверка при подключении: токен рабочий, бот/сообщество доступны. Возвращает человекочитаемое имя. */
  verify(cred: Record<string, string>): Promise<string>;
  publish(input: PublishInput, cred: Record<string, string>): Promise<PublishOutput>;
}

export class UncertainDelivery extends PublishError { constructor(message = "Площадка не подтвердила результат. Проверьте канал перед повторной отправкой.") { super(message, false, true); } }
