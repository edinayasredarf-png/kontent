import { UncertainDelivery, PublishError, type Provider } from "./types";
import { chunk, toPlain } from "./format";

/** credentials: token (от @BotFather), target (@username канала или числовой id; бот — админ канала). */
interface Tg<T> { ok: boolean; result?: T; description?: string; error_code?: number; parameters?: { retry_after?: number } }

/**
 * Telegram сам скачивает картинку для превью по нашей ссылке. Если ссылка ему недоступна (защита от ботов на хостинге, неверный адрес),
 * пост вышел бы без картинки. Поэтому заранее проверяем ссылку тем же способом, каким ходит Telegram, и при неудаче шлём фото отдельным сообщением.
 */
async function imageReachable(url: string): Promise<boolean> {
  try {
    const r = await fetch(url, { headers: { "User-Agent": "TelegramBot (like TwitterBot)" }, redirect: "follow", signal: AbortSignal.timeout(8000) });
    await r.body?.cancel().catch(() => {});
    return r.ok && /^image\//i.test(r.headers.get("content-type") ?? "");
  } catch { return false; }
}

const API = () => (process.env.TELEGRAM_API_BASE?.trim() || "https://api.telegram.org").replace(/\/+$/, "");

export async function telegramCall<T>(token: string, method: string, body: Record<string, unknown> | FormData): Promise<T> {
  let res: Response;
  try {
    const form = body instanceof FormData;
    res = await fetch(`${API()}/bot${token}/${method}`, { method: "POST", ...(form ? {} : { headers: { "Content-Type": "application/json" } }), body: form ? body : JSON.stringify(body), signal: AbortSignal.timeout(form ? 45_000 : 20_000) });
  } catch (e) { throw method.startsWith("send") ? new UncertainDelivery("Telegram не подтвердил отправку. Проверьте канал перед повтором.") : new PublishError("Telegram временно недоступен", true); }
  const j = (await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }))) as Tg<T>;
  if(method.startsWith("send")&&(res.status>=500||(!j.ok&&res.ok&&j.description===`HTTP ${res.status}`)))throw new UncertainDelivery("Telegram не подтвердил результат отправки. Проверьте канал.");
  if (!j.ok) {
    const code = j.error_code ?? res.status;
    // 401/403/400 — конфигурация (токен, права, чат): повтор не поможет
    throw new PublishError(`Telegram ${method}: ${j.description ?? "ошибка"}`, code === 429 || code >= 500);
  }
  if(method.startsWith("send")){
    const messages=Array.isArray(j.result)?j.result:[j.result];
    if(!messages.length||messages.some(m=>!m||typeof m!=="object"||!Number.isSafeInteger((m as {message_id?:number}).message_id)))throw new UncertainDelivery("Telegram не подтвердил ID отправленного сообщения. Проверьте канал.");
  }
  return j.result as T;
}

const need = (c: Record<string, string>) => {
  const token = c.shared === "1" ? process.env.TELEGRAM_BOT_TOKEN?.trim() : c.token;
  if (!token || !c.target) throw new PublishError("Для Telegram нужны токен бота и чат (@канал или id)");
  return { token, target: c.target.trim() };
};

export const telegram: Provider = {
  kind: "telegram",
  async verify(c) {
    const { token, target } = need(c);
    const me = await telegramCall<{ id: number; username: string }>(token, "getMe", {});
    const chat = await telegramCall<{ title?: string; username?: string }>(token, "getChat", { chat_id: target });
    const member = await telegramCall<{ status: string; can_post_messages?: boolean }>(token, "getChatMember", { chat_id: target, user_id: me.id });
    if (member.status !== "administrator" && member.status !== "creator") throw new PublishError("Бот не администратор канала — добавьте его с правом публикации");
    if (member.status === "administrator" && member.can_post_messages === false) throw new PublishError("У бота нет права публиковать сообщения");
    return `${chat.title ?? chat.username ?? target} (бот @${me.username})`;
  },
  async publish(input, c) {
    const { token, target } = need(c);
    const send = <T>(token:string,method:string,body:Record<string,unknown>|FormData):Promise<T>=>{if(body instanceof FormData){if(input.settings?.disableNotifications)body.set('disable_notification','true');if(input.settings?.protectContent)body.set('protect_content','true');}else {body={...body,...(input.settings?.disableNotifications?{disable_notification:true}:{}),...(input.settings?.protectContent?{protect_content:true}:{}),...(input.settings?.disablePreview?{link_preview_options:{is_disabled:true}}:{})};}return telegramCall<T>(token,method,body);};
    const plain = toPlain(input.text);
    let first: number | null = null;
    let warning: string | undefined;
    let rest = plain;
    try {
    if(input.video){const f=new FormData();f.set('chat_id',target);const animation=input.video.mime==='image/gif',document=input.video.mime==='video/webm';f.set(animation?'animation':document?'document':'video',new Blob([new Uint8Array(input.video.data)],{type:input.video.mime}),animation?'animation.gif':document?'video.webm':'video.mp4');if(plain.length<=1024)f.set('caption',plain);if(input.settings?.disableNotifications)f.set('disable_notification','true');if(input.settings?.protectContent)f.set('protect_content','true');first=(await send<{message_id:number}>(token,animation?'sendAnimation':document?'sendDocument':'sendVideo',f)).message_id;rest=plain.length<=1024?'':plain;}
    if(input.images&&input.images.length>10)throw new PublishError("Telegram: максимум 10 изображений");
    if (input.poll) {
      // подводка — обычным сообщением, затем встроенный опрос (анонимный, один ответ)
      if (plain) first = (await send<{ message_id: number }>(token, "sendMessage", { chat_id: target, text: plain.slice(0, 4000) })).message_id;
      const opts = input.poll.options.map((t) => ({ text: t.slice(0, 100) })).slice(0, 10);
      const p = await send<{ message_id: number }>(token, "sendPoll", { chat_id: target, question: input.poll.question.slice(0, 300), options: opts, is_anonymous: true, ...(input.poll.multi ? { allows_multiple_answers: true } : {}) });
      first ??= p.message_id;
      const handle0 = target.startsWith("@") ? target.slice(1) : null;
      return { externalId: String(first), url: handle0 ? `https://t.me/${handle0}/${first}` : null };
    }
    if (!input.video && input.images && input.images.length >= 2) {
      // карусель — альбом из 2–10 фото; подпись (до 1024 знаков) крепится к первому, иначе текст уходит следом отдельным сообщением
      const imgs = input.images.slice(0, 10);
      const fits = plain.length <= 1024;
      const f = new FormData();
      f.set("chat_id", target);
      f.set("media", JSON.stringify(imgs.map((_, i) => ({ type: "photo", media: `attach://p${i}`, ...(i === 0 && fits && plain ? { caption: plain } : {}) }))));
      imgs.forEach((im, i) => f.set(`p${i}`, new Blob([new Uint8Array(im.data)], { type: im.mime }), `slide-${i + 1}.jpg`));
      try { first = (await send<{ message_id: number }[]>(token, "sendMediaGroup", f))[0]?.message_id ?? null; if (fits) rest = ""; }
      catch (e) {
        if (((e as PublishError).uncertain || (e as PublishError).retryable)) throw e;
        throw new PublishError(`Пост не опубликован: слайды не отправились (${(e as Error).message})`);
      }
    } else if (!input.video && (input.image || input.images?.length)) {
      const one = (input.image ?? input.images![0])!;
      // подпись к фото — до 1024 знаков; если текст длиннее, фото уходит без подписи, а текст следом
      const fits = plain.length <= 1024;
      // длинный текст не помещается в подпись: одним сообщением — текст с картинкой-превью над ним (по публичной ссылке)
      let linkOk = false;
      if (!fits && !input.settings?.disablePreview && input.imageUrl && plain.length <= 4000) {
        linkOk = await imageReachable(input.imageUrl);
        if (!linkOk) warning = "Картинка отправлена отдельным сообщением: Telegram не смог бы скачать её по ссылке сайта (проверьте APP_URL и защиту от ботов на хостинге)";
      }
      if (linkOk) {
        try {
          first = (await send<{ message_id: number }>(token, "sendMessage", { chat_id: target, text: plain, link_preview_options: { url: input.imageUrl, show_above_text: true, prefer_large_media: true } })).message_id;
          rest = "";
        } catch (e) { if (((e as PublishError).uncertain || (e as PublishError).retryable)) throw e; }
      }
      const f = new FormData();
      f.set("chat_id", target);
      if (fits) f.set("caption", plain);
      f.set("photo", new Blob([new Uint8Array(one.data)], { type: one.mime }), "image.jpg");
      try { if (first == null) first = (await send<{ message_id: number }>(token, "sendPhoto", f)).message_id; if (fits) rest = ""; }
      catch (e) {
        if (((e as PublishError).uncertain || (e as PublishError).retryable)) throw e; // временный сбой — повторит воркер, дубль не получится: фото не ушло
        throw new PublishError(`Пост не опубликован: картинка не отправилась (${(e as Error).message})`);
      }
    }
    // Лимит Telegram — 4096 знаков на сообщение; длинные статьи уходят несколькими сообщениями подряд.
    const parts = rest ? chunk(rest, 4000) : [];
    for (const text of parts) {
      const m = await send<{ message_id: number }>(token, "sendMessage", { chat_id: target, text, link_preview_options: { is_disabled: false } });
      first ??= m.message_id;
    }
    if (first == null) throw new PublishError("Telegram: пустой текст");
    const handle = target.startsWith("@") ? target.slice(1) : null;
    return { externalId: String(first), url: handle ? `https://t.me/${handle}/${first}` : null, warning };
    }catch(e){if(first!=null)throw new UncertainDelivery("Telegram получил часть материала. Проверьте канал и завершите публикацию вручную: повтор всего материала создаст дубль.");throw e;}
  },
};
