"use client";
import {
  cleanCrossSettings,
  type CrossSettingsType,
} from "@/lib/crossposting/model";
export function CrosspostingSettings({
  value,
  onChange,
}: {
  value?: CrossSettingsType;
  onChange: (v: CrossSettingsType) => void;
}) {
  const v = value || cleanCrossSettings({});
  const update = (p: Partial<CrossSettingsType>) => onChange({ ...v, ...p });
  return (
    <div className="space-y-4">
      <h3 className="text-lg font-semibold">Элементы и настройки</h3>
      {[
        ["link", "Ссылка"],
        ["source", "Ссылка на источник"],
        ["firstComment", "Первый комментарий · VK"],
      ].map(([key, label]) => (
        <label key={key} className="block space-y-2 text-sm">
          <span>{label}</span>
          <textarea
            className="input"
            value={String(v[key as keyof CrossSettingsType] || "")}
            onChange={(e) => update({ [key]: e.target.value })}
          />
        </label>
      ))}
      <details className="rounded-2xl bg-surface p-4">
        <summary>Геометка · VK</summary>
        <div className="mt-3 space-y-2">
          {[
            ["latitude", "Широта"],
            ["longitude", "Долгота"],
          ].map(([k, label]) => (
            <label key={k} className="block text-xs">
              {label}
              <input
                className="input"
                type="number"
                step="any"
                value={v[k as "latitude" | "longitude"] ?? ""}
                onChange={(e) =>
                  update({
                    [k]:
                      e.target.value === ""
                        ? undefined
                        : Number(e.target.value),
                  })
                }
              />
            </label>
          ))}
        </div>
      </details>
      <details className="rounded-2xl bg-surface p-4" open={!!v.poll}>
        <summary>Опрос · Telegram</summary>
        <label className="mt-3 flex gap-2 text-sm">
          <input
            type="checkbox"
            checked={!!v.poll}
            onChange={(e) =>
              update({
                poll: e.target.checked
                  ? { question: "Вопрос", options: ["Да", "Нет"] }
                  : undefined,
              })
            }
          />
          Добавить опрос
        </label>
        {v.poll && (
          <div className="mt-3 space-y-3">
            <input
              aria-label="Вопрос опроса"
              className="input"
              value={v.poll.question}
              onChange={(e) =>
                update({ poll: { ...v.poll!, question: e.target.value } })
              }
            />
            <label className="block text-xs">
              Варианты ответа, каждый с новой строки
              <textarea
                className="input min-h-32"
                value={v.poll.options.join("\n")}
                onChange={(e) =>
                  update({
                    poll: { ...v.poll!, options: e.target.value.split("\n") },
                  })
                }
              />
            </label>
            <label className="flex gap-2">
              <input
                type="checkbox"
                checked={!!v.poll.multi}
                onChange={(e) =>
                  update({ poll: { ...v.poll!, multi: e.target.checked } })
                }
              />
              Несколько ответов
            </label>
          </div>
        )}
      </details>
      {[
        ["disableNotifications", "Без звука · Telegram"],
        ["protectContent", "Защитить от пересылки · Telegram"],
        ["disablePreview", "Отключить превью ссылок · Telegram"],
      ].map(([k, label]) => (
        <label className="flex gap-2 text-sm" key={k}>
          <input
            type="checkbox"
            checked={!!v[k as keyof CrossSettingsType]}
            onChange={(e) => update({ [k]: e.target.checked })}
          />
          {label}
        </label>
      ))}
      <p className="text-xs text-ink3">
        Музыка VK и публикация историй требуют отдельной интеграции с площадкой.
        В текущем подключении они недоступны.
      </p>
    </div>
  );
}
