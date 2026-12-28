"use client";
import { useEffect, useState } from "react";
import { ChannelConnectPanel } from "./ChannelConnectPanel";
import { channelConnectionAvailability } from "@/lib/channel-connect-actions";
import { SOCIAL_NAMES, type SocialProvider } from "@/lib/social-oauth-catalog";
import { PostingSocialIcon } from "./PostingSocialIcon";
import { MaxBotPanel } from "./MaxBotPanel";
export function CrosspostingConnect({
  brandId,
  factoryId,
  onDone,
  maxBot,
  manage,
  previewOnly = false,
}: {
  brandId: string;
  factoryId: string;
  onDone: () => void;
  manage: boolean;
  previewOnly?: boolean;
  maxBot?: { name: string; link: string };
}) {
  const [provider, setProvider] = useState<
      SocialProvider | "vk" | "telegram" | "max" | ""
    >(""),
    [availability, setAvailability] = useState<Record<string, boolean>>({}),
    [error, setError] = useState("");
  useEffect(() => {
    if (manage && !previewOnly)
      channelConnectionAvailability()
        .then(setAvailability)
        .catch(() => setError("Не удалось проверить настройки подключений"));
  }, [manage, previewOnly]);
  if (!manage && !previewOnly)
    return (
      <p className="text-sm text-ink2">
        Подключить новый канал может владелец или администратор. Уже
        подключённые каналы доступны для выбора.
      </p>
    );
  return (
    <div className="space-y-4">
      <div className="posting-connect-list">
        {Object.entries({
          max: "MAX",
          vk: "ВКонтакте",
          telegram: "Telegram",
          facebook: "Facebook",
          instagram: "Instagram",
          pinterest: "Pinterest",
          ok: "Одноклассники",
        }).map(([key, label]) => (
          <button
            key={key}
            className="btn btn-ghost justify-between"
            onClick={() => setProvider(key as typeof provider)}
          >
            <PostingSocialIcon kind={key} />
            {label}
            <span className="text-xs text-ink3">
              {key === "max"
                ? maxBot
                  ? "Бот"
                  : "Требует настройки"
                : availability[key]
                  ? "Подключить"
                  : "Требует настройки приложения"}
            </span>
          </button>
        ))}
        {["youtube", "tiktok"].map((key) => (
          <a
            key={key}
            href={`/app/channels?kind=${key}`}
            target="_blank"
            rel="noreferrer"
            className="btn btn-ghost"
            title="Подключение через коннектор"
          >
            <PostingSocialIcon kind={key} />
            {key === "youtube" ? "YouTube" : "TikTok"}
          </a>
        ))}
      </div>
      {provider && provider !== "max" && (
        <ChannelConnectPanel
          key={`${provider}:${brandId}`}
          stayInEditor
          provider={provider}
          brandId={brandId}
          factoryId={factoryId}
          configured={!!availability[provider]}
          onDone={() => onDone()}
        />
      )}{" "}
      {provider === "max" &&
        (maxBot ? (
          <form onSubmit={(e) => e.preventDefault()}>
            <select
              className="sr-only"
              name="brand_id"
              value={brandId}
              onChange={() => {}}
              aria-hidden
            >
              <option value={brandId}>{brandId}</option>
            </select>
            <MaxBotPanel
              botLink={maxBot.link}
              botName={maxBot.name}
              factoryId={factoryId}
            />
          </form>
        ) : (
          <p className="text-sm text-ink2">
            Общий бот MAX ещё не настроен. Подключение по токену доступно в
            разделе каналов.
          </p>
        ))}
      <a target="_blank" className="btn btn-ghost" href="/app/channels">
        Все площадки и ручное подключение
      </a>
      <p role="status" className="text-xs text-bad">
        {error}
      </p>
    </div>
  );
}
