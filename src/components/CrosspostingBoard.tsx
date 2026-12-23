"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Star,
  MoreHorizontal,
  Copy,
  CalendarDays,
  List,
  Grid2X2,
  Download,
  RefreshCw,
} from "lucide-react";
import type { CrossRow } from "@/lib/crossposting/list";
import {
  cancelCrosspost,
  crosspostingDuplicate,
  crosspostingFavorite,
  crosspostingRetry,
  crosspostingDelete,
} from "@/lib/crossposting-actions";
const labels: Record<string, string> = {
  draft: "Черновики",
  scheduled: "Запланированы",
  published: "Опубликованы",
  failed: "Ошибки",
  unknown: "Требуют проверки",
  sending: "Отправляются",
  queued: "В очереди",
};
const status = (r: CrossRow) =>
  r.publications.some((p) => p.status === "unknown")
    ? "unknown"
    : r.publications.some((p) => p.status === "failed")
      ? "failed"
      : r.draft
        ? "draft"
        : r.publications.some((p) => p.status === "sending")
          ? "sending"
          : r.status === "published"
            ? "published"
            : r.publish_at || r.status === "scheduled"
              ? "scheduled"
              : r.status;
export function CrosspostingBoard({
  rows,
  factories,
}: {
  rows: CrossRow[];
  factories: { id: string; name: string }[];
}) {
  const router = useRouter(),
    [view, setView] = useState("list"),
    [state, setState] = useState(""),
    [factory, setFactory] = useState(""),
    [platform, setPlatform] = useState(""),
    [channel, setChannel] = useState(""),
    [query, setQuery] = useState(""),
    [period, setPeriod] = useState(0),
    [favorite, setFavorite] = useState(false),
    [page, setPage] = useState(1),
    [week, setWeek] = useState(new Date().toISOString().slice(0, 10)),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [from, setFrom] = useState(""),
    [to, setTo] = useState("");
  const filtered = rows.filter(
    (r) =>
      (!state || status(r) === state) &&
      (!factory || r.factory === factory) &&
      (!platform ||
        [...r.publications, ...(r.targets || [])].some(
          (p) => p.kind === platform,
        )) &&
      (!channel ||
        [...r.publications, ...(r.targets || [])].some(
          (p) => p.channel === channel,
        )) &&
      (!favorite || r.favorite) &&
      (!query ||
        `${r.id} ${r.topic} ${r.body}`
          .toLowerCase()
          .includes(query.toLowerCase())) &&
      (!period || Date.parse(r.created) > Date.now() - period * 86400000) &&
      (!from || Date.parse(r.publish_at || r.created) >= Date.parse(from)) &&
      (!to ||
        Date.parse(r.publish_at || r.created) < Date.parse(to) + 86400000),
  );
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), 5000);
    return () => clearTimeout(timer);
  }, [message]);
  useEffect(() => {
    setPage((p) => Math.min(p, Math.max(1, Math.ceil(filtered.length / 20))));
  }, [filtered.length]);
  async function act(fn: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function copyText(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setMessage(label);
    } catch {
      setMessage(
        "Не удалось скопировать. Проверьте разрешение браузера на буфер обмена.",
      );
    }
  }
  function exportRows() {
    const body = JSON.stringify(filtered, null, 2);
    const u = URL.createObjectURL(
      new Blob([body], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = u;
    a.download = "publications.json";
    a.click();
    URL.revokeObjectURL(u);
  }
  const start = new Date(`${week}T12:00:00`);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    return d;
  });
  const card = (r: CrossRow) => (
    <article key={r.id} className="space-y-3 rounded-3xl bg-tile p-5">
      <div className="flex items-start gap-3">
        {(r.media[0] || r.image_id) && (
          <img
            src={`/api/assets/${r.media[0] || r.image_id}`}
            alt="Вложение"
            className="h-20 w-20 rounded-xl object-cover"
          />
        )}
        <div className="min-w-0 flex-1">
          <span className={`chip ${status(r) === "failed" ? "text-bad" : ""}`}>
            {labels[status(r)] || status(r)}
          </span>
          <h2 className="mt-2 line-clamp-2 font-semibold">{r.topic}</h2>
          <p className="mt-1 text-xs text-ink3">
            {r.brand} ·{" "}
            {new Date(r.publish_at || r.created).toLocaleString("ru-RU")}
          </p>
        </div>
        <button
          aria-label="В избранное"
          className={r.favorite ? "text-amber-500" : ""}
          disabled={busy}
          onClick={() => act(() => crosspostingFavorite(r.id, !r.favorite))}
        >
          <Star size={18} fill={r.favorite ? "currentColor" : "none"} />
        </button>
        <details className="relative">
          <summary
            className="cursor-pointer list-none p-1"
            aria-label="Действия публикации"
          >
            <MoreHorizontal size={18} />
          </summary>
          <div className="absolute right-0 z-20 w-56 space-y-2 rounded-2xl border border-line bg-surface p-3 shadow-xl">
            {r.draft && (
              <a
                className="block p-2 text-sm"
                href={`/app/crossposting?edit=${r.id}`}
              >
                Редактировать
              </a>
            )}
            <button
              disabled={busy}
              className="block p-2 text-sm"
              onClick={() =>
                act(async () => {
                  const id = await crosspostingDuplicate(r.id);
                  router.push(`/app/crossposting?edit=${id}`);
                })
              }
            >
              Создать копию
            </button>
            <button
              className="block p-2 text-sm"
              onClick={() => void copyText(r.id, "ID скопирован")}
            >
              Копировать ID
            </button>
            {r.publications.find((p) => p.url) && (
              <button
                className="block p-2 text-sm"
                onClick={() =>
                  void copyText(
                    r.publications.find((p) => p.url)!.url!,
                    "Ссылка скопирована",
                  )
                }
              >
                Поделиться ссылкой
              </button>
            )}
            <button
              disabled={busy}
              className="block p-2 text-sm text-bad"
              onClick={() => {
                if (
                  window.confirm(
                    "Удалить публикацию из кросспостинга? Запланированные отправки будут отменены. Опубликованные посты в соцсетях останутся.",
                  )
                )
                  void act(async () => {
                    await crosspostingDelete(r.id);
                    setMessage("Публикация удалена");
                  });
              }}
            >
              Удалить
            </button>
            <a className="block p-2 text-sm" href="/app/analytics">
              Аналитика
            </a>
            {["scheduled", "failed"].includes(status(r)) &&
              !r.publications.some((p) =>
                ["published", "sending", "unknown"].includes(p.status),
              ) && (
                <button
                  disabled={busy}
                  className="block p-2 text-sm"
                  onClick={() => act(() => cancelCrosspost(r.id))}
                >
                  Вернуть в черновик
                </button>
              )}
            {status(r) === "failed" &&
              !r.publications.some((p) => p.status === "unknown") && (
                <button
                  disabled={busy}
                  className="block p-2 text-sm"
                  onClick={() => act(() => crosspostingRetry(r.id))}
                >
                  Повторить ошибки
                </button>
              )}
          </div>
        </details>
      </div>
      <p className="line-clamp-3 whitespace-pre-wrap text-sm text-ink2">
        {r.body}
      </p>
      <div className="space-y-1">
        {r.publications.map((p) => (
          <div key={p.id} className="text-xs">
            <span className={p.status === "failed" ? "text-bad" : "text-ink2"}>
              {p.channel} · {labels[p.status] || p.status}
            </span>
            {p.url && (
              <a
                className="ml-2 underline"
                target="_blank"
                rel="noreferrer"
                href={p.url}
              >
                Открыть пост
              </a>
            )}
            {p.error && <p className="mt-1 text-bad">{p.error}</p>}
          </div>
        ))}
      </div>
      {r.draft && (
        <a className="btn btn-ghost" href={`/app/crossposting?edit=${r.id}`}>
          Продолжить
        </a>
      )}
    </article>
  );
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <button
          className="pill"
          onClick={() => {
            setState("");
            setPage(1);
          }}
        >
          Все · {rows.length}
        </button>
        {Object.entries(labels)
          .filter(([k]) => rows.some((r) => status(r) === k))
          .map(([k, label]) => (
            <button
              key={k}
              className={`pill ${state === k ? "ring-2 ring-blue-500" : ""}`}
              onClick={() => {
                setState(k);
                setPage(1);
              }}
            >
              {label} · {rows.filter((r) => status(r) === k).length}
            </button>
          ))}
        <button
          className="pill"
          onClick={() => {
            setFavorite(!favorite);
            setPage(1);
          }}
        >
          <Star size={14} />
          {favorite ? "Все" : "Избранное"}
        </button>
        <button className="pill" onClick={() => router.refresh()}>
          <RefreshCw size={14} />
        </button>
        <div className="ml-auto flex gap-1">
          {(
            [
              ["list", List],
              ["grid", Grid2X2],
              ["week", CalendarDays],
            ] as const
          ).map(([k, Icon]) => (
            <button
              key={String(k)}
              className="pill"
              aria-label={String(k)}
              onClick={() => setView(String(k))}
            >
              {typeof Icon !== "string" && <Icon size={16} />}
            </button>
          ))}
        </div>
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[1fr_280px]">
        <main className="min-w-0">
          {message && (
            <div
              role="status"
              aria-live="polite"
              className="fixed bottom-6 right-6 z-[90] max-w-sm rounded-2xl border border-line bg-surface px-5 py-4 text-sm text-ink shadow-xl"
            >
              {message}
            </div>
          )}
          {view === "week" ? (
            <>
              <div className="mb-4 flex flex-wrap gap-2">
                <button
                  className="pill"
                  onClick={() => {
                    const d = new Date(`${week}T12:00:00`);
                    d.setDate(d.getDate() - 7);
                    setWeek(d.toISOString().slice(0, 10));
                  }}
                >
                  ←
                </button>
                <input
                  aria-label="Неделя"
                  type="date"
                  className="input !w-auto"
                  value={week}
                  onChange={(e) => setWeek(e.target.value)}
                />
                <button
                  className="pill"
                  onClick={() => {
                    const d = new Date(`${week}T12:00:00`);
                    d.setDate(d.getDate() + 7);
                    setWeek(d.toISOString().slice(0, 10));
                  }}
                >
                  →
                </button>
                <button
                  className="pill"
                  onClick={() => setWeek(new Date().toISOString().slice(0, 10))}
                >
                  Сегодня
                </button>
              </div>
              <div className="grid gap-3 overflow-x-auto md:grid-cols-7">
                {days.map((day) => (
                  <div key={day.toISOString()} className="min-w-40 space-y-3">
                    <h3 className="text-sm font-semibold">
                      {day.toLocaleDateString("ru-RU", {
                        weekday: "short",
                        day: "numeric",
                        month: "short",
                      })}
                    </h3>
                    {filtered
                      .filter(
                        (r) =>
                          new Date(
                            r.publish_at ||
                              r.publications.find((p) => p.at)?.at ||
                              r.created,
                          ).toDateString() === day.toDateString(),
                      )
                      .map(card)}
                  </div>
                ))}
              </div>
            </>
          ) : (
            <>
              <div
                className={
                  view === "grid" ? "grid gap-3 md:grid-cols-2" : "space-y-3"
                }
              >
                {filtered.slice((page - 1) * 20, page * 20).map(card)}
              </div>
              {!filtered.length && (
                <div className="rounded-3xl bg-tile p-12 text-center">
                  <h2 className="text-xl font-semibold">Публикаций пока нет</h2>
                  <p className="mt-2 text-ink2">
                    Создайте первый пост или измените фильтры.
                  </p>
                </div>
              )}
              {filtered.length > 20 && (
                <div className="mt-4 flex items-center justify-between">
                  <button
                    className="pill"
                    disabled={page <= 1}
                    onClick={() => setPage(page - 1)}
                  >
                    Назад
                  </button>
                  <span className="text-xs text-ink2">
                    {page} / {Math.max(1, Math.ceil(filtered.length / 20))}
                  </span>
                  <button
                    className="pill"
                    disabled={page * 20 >= filtered.length}
                    onClick={() => setPage(page + 1)}
                  >
                    Далее
                  </button>
                </div>
              )}
            </>
          )}
        </main>
        <aside className="space-y-4 rounded-3xl bg-tile p-5">
          <h3 className="font-semibold">Фильтры публикаций</h3>
          <input
            className="input"
            placeholder="Поиск по тексту или ID"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
          />
          <select
            className="input"
            value={factory}
            onChange={(e) => {
              setFactory(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Все заводы</option>
            {factories.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <select
            className="input"
            value={platform}
            onChange={(e) => {
              setPlatform(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Все соцсети</option>
            {[
              ...new Set(
                rows.flatMap((r) => r.publications.map((p) => p.kind)),
              ),
            ].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <select
            className="input"
            value={channel}
            onChange={(e) => {
              setChannel(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Все каналы</option>
            {[
              ...new Set(
                rows.flatMap((r) => r.publications.map((p) => p.channel)),
              ),
            ].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <div className="flex flex-wrap gap-1">
            {[0, 3, 7, 30].map((n) => (
              <button
                key={n}
                className={`pill ${period === n ? "ring-2 ring-blue-500" : ""}`}
                onClick={() => {
                  setPeriod(n);
                  setPage(1);
                }}
              >
                {n || "Все"}
                {n ? " дней" : ""}
              </button>
            ))}
          </div>
          <label className="block text-xs">
            С даты
            <input
              className="input"
              type="date"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label className="block text-xs">
            По дату
            <input
              className="input"
              type="date"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <button
            className="btn btn-ghost w-full"
            onClick={() => {
              setFactory("");
              setPlatform("");
              setChannel("");
              setQuery("");
              setPeriod(0);
              setState("");
              setFrom("");
              setTo("");
              setFavorite(false);
              setPage(1);
            }}
          >
            Сбросить фильтры
          </button>
          <button className="btn btn-ghost w-full" onClick={exportRows}>
            <Download size={14} />
            Экспорт выборки
          </button>
          <p className="text-xs text-ink3">
            Показаны последние {rows.length} материалов (максимум 1000). Время
            отображается в часовом поясе устройства.
          </p>
        </aside>
      </div>
    </div>
  );
}
