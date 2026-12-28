"use client";
import { useEffect, useState } from "react";
import {
  Heart,
  MessageSquare,
  FileText,
  Snowflake,
  SpellCheck,
  Pencil,
  Trash2,
  PenLine,
} from "lucide-react";
import { crosspostingPreferences } from "@/lib/crossposting-actions";
import type { AiCard } from "@/lib/crossposting/model";
const assistants = [
  {
    mode: "post",
    title: "Написать пост",
    tags: ["Посты"],
    description: "Задайте тему поста, ключевые слова и выберите стиль",
    icon: PenLine,
  },
  {
    mode: "chat",
    title: "Чат с ассистентом",
    tags: ["Инструменты", "Идеи"],
    description:
      "Напиши свой запрос в свободной форме и получи уникальный ответ",
    icon: MessageSquare,
  },
  {
    mode: "rewrite",
    title: "Переписать текст",
    tags: ["Текст", "Посты"],
    description: "Выберите стиль рерайта и получите новый, уникальный текст",
    icon: Snowflake,
  },
  {
    mode: "draft",
    title: "Пост из черновика",
    tags: ["Посты"],
    description: "Добавьте ваш черновик и получите полноценную публикацию",
    icon: FileText,
  },
  {
    mode: "correct",
    title: "Исправить ошибки",
    tags: ["Текст", "Посты"],
    description: "Исправьте орфографические и грамматические ошибки в тексте",
    icon: SpellCheck,
  },
];
export function CrosspostingAiCatalog({
  onSelect,
  onCard,
  previewOnly = false,
  previewCards = [],
}: {
  onSelect: (mode: string) => void;
  onCard: (card: AiCard) => void;
  previewOnly?: boolean;
  previewCards?: AiCard[];
}) {
  const [tab, setTab] = useState("assistants"),
    [cards, setCards] = useState<AiCard[]>(previewOnly ? previewCards : []),
    [chats, setChats] = useState<{ role: string; text: string }[]>([]),
    [message, setMessage] = useState("");
  useEffect(() => {
    if (!previewOnly)
      crosspostingPreferences()
        .then((r) => {
          setCards(r.cards);
          setChats(r.chats);
        })
        .catch(() => setMessage("Не удалось загрузить карточки"));
  }, [previewOnly]);
  async function store(next: AiCard[]) {
    setCards(next);
    if (!previewOnly)
      try {
        await crosspostingPreferences({ cards: next, chats });
      } catch {
        setMessage("Не удалось сохранить карточки");
      }
  }
  return (
    <div className="posting-ai-catalog">
      <h3>AI ассистент</h3>
      <div className="posting-panel-tabs">
        <button
          className={tab === "assistants" ? "active" : ""}
          onClick={() => setTab("assistants")}
        >
          Ассистенты
        </button>
        <button
          className={tab === "cards" ? "active" : ""}
          onClick={() => setTab("cards")}
        >
          Мои карточки
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      {tab === "assistants" ? (
        assistants.map((a) => (
          <article key={a.mode} className="posting-assistant">
            <div className="posting-assistant-tags">
              {a.tags.map((t) => (
                <span key={t}>{t}</span>
              ))}
              <button
                aria-label={`В избранное: ${a.title}`}
                onClick={() =>
                  void store(
                    cards.some((c) => c.id === `assistant:${a.mode}`)
                      ? cards.filter((c) => c.id !== `assistant:${a.mode}`)
                      : [
                          ...cards,
                          {
                            id: `assistant:${a.mode}`,
                            name: a.title,
                            prompt: a.mode,
                            favorite: true,
                          },
                        ],
                  )
                }
              >
                <Heart
                  size={22}
                  fill={
                    cards.some((c) => c.id === `assistant:${a.mode}`)
                      ? "currentColor"
                      : "none"
                  }
                />
              </button>
            </div>
            <button
              className="posting-assistant-main"
              onClick={() => onSelect(a.mode)}
            >
              <span className="posting-assistant-icon">
                <a.icon size={26} />
              </span>
              <span>
                <strong>{a.title}</strong>
                <small>{a.description}</small>
              </span>
            </button>
          </article>
        ))
      ) : (
        <div className="posting-saved-cards">
          {cards
            .filter((c) => !c.id.startsWith("assistant:"))
            .map((c) => (
              <article key={c.id}>
                <span className="posting-card-kind">
                  <PenLine size={18} />
                  Написать пост
                </span>
                <strong>{c.name}</strong>
                <p>{c.text || c.prompt}</p>
                <footer>
                  <time>
                    {c.created
                      ? new Date(c.created).toLocaleString("ru-RU", {
                          day: "numeric",
                          month: "long",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : "Сохранённая карточка"}
                  </time>
                  <button
                    title="Удалить карточку"
                    aria-label="Удалить карточку"
                    onClick={() => {
                      if (confirm("Удалить карточку?"))
                        void store(cards.filter((x) => x.id !== c.id));
                    }}
                  >
                    <Trash2 size={17} />
                  </button>
                  <button
                    className="posting-edit-card"
                    title="Редактировать карточку"
                    aria-label="Редактировать карточку"
                    onClick={() => onCard(c)}
                  >
                    <Pencil size={18} />
                  </button>
                </footer>
              </article>
            ))}
          {!cards.some((c) => !c.id.startsWith("assistant:")) && (
            <p className="posting-panel-empty">
              Сохраните результат ассистента, чтобы вернуться к нему позже.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
