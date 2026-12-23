"use client";
import { useEffect, useState } from "react";
import {
  crosspostingPreferences,
  crosspostingWrite,
} from "@/lib/crossposting-actions";
import type { AiCard } from "@/lib/crossposting/model";
export function CrosspostingChat({
  factory,
  body,
  onApply,
  price,
}: {
  factory: string;
  body: string;
  onApply: (v: string) => void;
  price: string;
}) {
  const [chats, setChats] = useState<{ role: string; text: string }[]>([]),
    [cards, setCards] = useState<AiCard[]>([]),
    [prompt, setPrompt] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [selected, setSelected] = useState<number[]>([]);
  useEffect(() => {
    crosspostingPreferences()
      .then((r) => {
        setChats(r.chats);
        setCards(r.cards);
      })
      .catch(() => setMessage("Не удалось загрузить сохранённые карточки"));
  }, []);
  async function save() {
    try {
      await crosspostingPreferences({ cards, chats });
      setMessage("Карточки и чат сохранены");
    } catch (e) {
      setMessage((e as Error).message);
    }
  }
  return (
    <div className="space-y-4">
      <h3 className="text-lg font-semibold">Чат и мои карточки</h3>
      <div className="flex flex-wrap gap-2">
        {[
          "Предложи идеи постов",
          "Составь контент-план",
          "Придумай 10 шуток",
          "Расскажи о страхах покупателей",
          "Напиши заголовки по AIDA",
        ].map((p) => (
          <button key={p} className="pill text-xs" onClick={() => setPrompt(p)}>
            {p}
          </button>
        ))}
      </div>
      <details>
        <summary>Мои карточки ({cards.length})</summary>
        <div className="mt-3 space-y-2">
          {[...cards]
            .sort((a, b) => Number(b.favorite) - Number(a.favorite))
            .map((c) => (
              <div key={c.id} className="rounded-xl bg-surface p-3">
                <button
                  className="text-left text-sm"
                  onClick={() => setPrompt(c.prompt)}
                >
                  {c.name}
                </button>
                <div className="mt-2 flex gap-3 text-xs">
                  <button
                    onClick={() =>
                      setCards(
                        cards.map((x) =>
                          x.id === c.id ? { ...x, favorite: !x.favorite } : x,
                        ),
                      )
                    }
                  >
                    {c.favorite ? "★" : "☆"}
                  </button>
                  <button
                    onClick={() => setCards(cards.filter((x) => x.id !== c.id))}
                  >
                    Удалить
                  </button>
                </div>
              </div>
            ))}
        </div>
      </details>
      <div className="space-y-3">
        {chats.map((m, i) => (
          <div
            key={i}
            className={`rounded-2xl p-4 text-sm ${m.role === "user" ? "bg-accent-soft" : "bg-surface"}`}
          >
            <p className="whitespace-pre-wrap">{m.text}</p>
            {m.role === "assistant" && (
              <label className="mt-2 flex gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={selected.includes(i)}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? [...selected, i]
                        : selected.filter((x) => x !== i),
                    )
                  }
                />
                Выбрать ответ
              </label>
            )}
            {m.role === "assistant" && (
              <div className="mt-3 flex gap-2">
                <button className="pill" onClick={() => onApply(m.text)}>
                  В пост
                </button>
                <button
                  className="pill"
                  onClick={() => navigator.clipboard.writeText(m.text)}
                >
                  Копировать
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
      <button
        className="btn btn-ghost"
        disabled={!selected.length}
        onClick={() => {
          onApply(
            selected
              .map((i) => chats[i]?.text)
              .filter(Boolean)
              .join("\n\n"),
          );
          setSelected([]);
        }}
      >
        Добавить выбранные ответы ({selected.length})
      </button>
      <textarea
        className="input min-h-28"
        placeholder="Ваш запрос ассистенту"
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <button
          disabled={busy || !prompt.trim()}
          className="btn btn-primary"
          onClick={async () => {
            setBusy(true);
            setMessage("");
            const input = prompt;
            try {
              const r = await crosspostingWrite(
                factory,
                "chat",
                input,
                `${body}\n\nИстория разговора:\n${chats
                  .slice(-6)
                  .map((m) => m.text)
                  .join("\n")}`.slice(0, 20000),
                "Стиль бренда",
                "Русский",
                1700,
              );
              if (!r.ok) throw Error(r.error);
              setChats((v) =>
                [
                  ...v,
                  { role: "user", text: input },
                  { role: "assistant", text: r.text },
                ].slice(-30),
              );
              setPrompt("");
              setSelected([]);
            } catch (e) {
              setMessage((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Думаю…" : `Отправить · ${price}`}
        </button>
        <button
          className="btn btn-ghost"
          disabled={!prompt.trim()}
          onClick={() => {
            const name = window.prompt("Название карточки");
            if (name)
              setCards([...cards, { id: crypto.randomUUID(), name, prompt }]);
          }}
        >
          Создать карточку
        </button>
        <button className="btn btn-ghost" onClick={save}>
          Сохранить чат
        </button>
      </div>
      <p role="status" className="text-xs text-ink2">
        {message}
      </p>
    </div>
  );
}
