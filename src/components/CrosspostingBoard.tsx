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
  ImagePlus,
  ChevronRight,
  ChevronDown,
  Image,
  Instagram,
  PanelsTopLeft,
  Eye,
  Infinity as InfinityIcon,
  Clock,
  CheckCircle2,
  AlertCircle,
  Archive,
  ArrowDownWideNarrow,
  Columns2,
  X,
} from "lucide-react";
import { PostingCalendar } from "./PostingCalendar";
import { PostingSocialIcon } from "./PostingSocialIcon";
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
  onCreate,
  onDrafts,
}: {
  onCreate?: () => void;
  onDrafts?: () => void;
  rows: CrossRow[];
  factories: { id: string; name: string }[];
}) {
  const router = useRouter(),
    [view, setView] = useState("list"),
    [filters, setFilters] = useState(false),
    [type, setType] = useState(""),
    [reverse, setReverse] = useState(false),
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
      (!type ||
        (type === "image"
          ? !!(r.media.length || r.image_id)
          : type === "video"
            ? !!r.video
            : r.kind === type)) &&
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
    <article
      key={r.id}
      className="posting-board-card space-y-3 rounded-3xl bg-tile p-5"
    >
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
    <div
      className={`posting-board ${filters ? "posting-board-with-filters" : ""}`}
    >
      <div className="posting-board-toolbar">
        <button className="posting-create" onClick={onCreate}>
          <Image size={21} />
          Создать пост
        </button>
        <button className="posting-outline" onClick={onDrafts}>
          Черновики
          <ChevronRight size={20} />
        </button>
        <div className="posting-board-views">
          {(
            [
              ["list", List],
              ["week", Columns2],
              ["grid", Instagram],
            ] as const
          ).map(([key, Icon]) => (
            <button
              key={key}
              aria-label={
                key === "list"
                  ? "Список"
                  : key === "week"
                    ? "Календарь"
                    : "Сетка"
              }
              className={view === key ? "active" : ""}
              onClick={() => setView(key)}
            >
              {key === "list" ? (
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                >
                  <rect x="3" y="3" width="18" height="6" rx="2" />
                  <rect x="3" y="15" width="18" height="6" rx="2" />
                </svg>
              ) : (
                <Icon size={22} />
              )}
            </button>
          ))}
          <button
            aria-label="Фильтры постов"
            className={`posting-filter-toggle ${filters ? "active" : ""}`}
            onClick={() => setFilters(!filters)}
          >
            <Eye size={21} />
            <ChevronDown size={12} />
          </button>
        </div>
      </div>
      {rows.length > 0 && (
        <div className="posting-status-toolbar">
          <button title="Обновить" onClick={() => router.refresh()}>
            <RefreshCw size={19} />
          </button>
          <button title="Изменить порядок" onClick={() => setReverse(!reverse)}>
            <ArrowDownWideNarrow size={20} />
          </button>
          {(
            [
              ["", InfinityIcon, "Все"],
              ["scheduled", Clock, "Запланированы"],
              ["published", CheckCircle2, "Опубликованы"],
              ["draft", Archive, "Черновики"],
              ["failed", AlertCircle, "Ошибки"],
            ] as const
          ).map(([key, Icon, label]) => (
            <button
              key={key}
              title={label}
              aria-label={label}
              className={state === key ? "active" : ""}
              onClick={() => {
                setState(key);
                setPage(1);
              }}
            >
              <Icon size={16} />
              {rows.filter((r) => !key || status(r) === key).length}
            </button>
          ))}
          <button
            title="Избранное"
            aria-label="Избранное"
            className={favorite ? "active" : ""}
            onClick={() => {
              setFavorite(!favorite);
              setPage(1);
            }}
          >
            <Star size={17} fill={favorite ? "currentColor" : "none"} />
          </button>
        </div>
      )}
      <div className="posting-board-layout">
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
                {(reverse ? [...filtered].reverse() : filtered)
                  .slice((page - 1) * 20, page * 20)
                  .map(card)}
              </div>
              {!filtered.length && (
                <div className="posting-board-empty">
                  <h2 className="text-xl font-semibold">
                    Пока ничего не запланировано
                  </h2>
                  <p className="mt-2 text-ink2">
                    Запланируйте свой первый пост в Juicer.AI
                  </p>
                  <button className="posting-create" onClick={onCreate}>
                    <Image size={21} />
                    Создать пост
                  </button>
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
        {filters && (
          <aside className="posting-board-filters">
            <button
              className="posting-mobile-filter-close"
              aria-label="Закрыть фильтры"
              onClick={() => setFilters(false)}
            >
              <X size={20} />
            </button>
            <header>
              <h3>Фильтр постов</h3>
              <button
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
                  setType("");
                  setPage(1);
                }}
              >
                Сбросить фильтры
              </button>
            </header>
            <section>
              <h4>Период</h4>
              <div className="posting-period">
                {[0, 3, 7, 30].map((n) => (
                  <button
                    key={n}
                    className={period === n ? "active" : ""}
                    onClick={() => {
                      setPeriod(n);
                      setPage(1);
                    }}
                  >
                    {n ? (
                      `${n} ${n === 3 ? "дня" : "дней"}`
                    ) : (
                      <InfinityIcon size={20} />
                    )}
                  </button>
                ))}
              </div>
              <PostingCalendar
                value={from === to ? from : ""}
                dates={rows.map((r) => r.publish_at || r.created)}
                onChange={(v) => {
                  setFrom(v);
                  setTo(v);
                  setPage(1);
                }}
              />
            </section>
            <section>
              <h4>Завод/Бренд</h4>
              <select
                className="input"
                value={factory}
                onChange={(e) => {
                  setFactory(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Проект не выбран</option>
                {factories.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </section>
            <section>
              <h4>Социальная сеть</h4>
              <div className="posting-network-filter">
                <button
                  className={!platform ? "active" : ""}
                  title="Все соцсети"
                  onClick={() => setPlatform("")}
                >
                  <InfinityIcon size={22} />
                </button>
                {[
                  "instagram",
                  "telegram",
                  "telegram_stories",
                  "viber",
                  "facebook",
                  "vk",
                  "x",
                  "ok",
                  "discord",
                  "linkedin",
                  "pinterest",
                  "youtube",
                  "tiktok",
                  "max",
                  "avito",
                ].map((k) => (
                  <button
                    key={k}
                    className={platform === k ? "active" : ""}
                    title={k}
                    aria-label={k}
                    onClick={() => {
                      setPlatform(platform === k ? "" : k);
                      setPage(1);
                    }}
                  >
                    <PostingSocialIcon kind={k} size={32} />
                  </button>
                ))}
              </div>
            </section>
            <section>
              <h4>Тип</h4>
              <div className="posting-period">
                {(
                  [
                    ["", InfinityIcon, "Все форматы"],
                    ["image", ImagePlus, "Фото"],
                    ["video", Grid2X2, "Видео"],
                    ["carousel", Columns2, "Карусель"],
                  ] as const
                ).map(([key, Icon, label]) => (
                  <button
                    key={key}
                    title={label}
                    aria-label={label}
                    className={type === key ? "active" : ""}
                    onClick={() => {
                      setType(key);
                      setPage(1);
                    }}
                  >
                    <Icon size={23} />
                  </button>
                ))}
              </div>
            </section>
            <section>
              <h4>Паблик</h4>
              <div className="posting-channel-filter">
                <button onClick={() => setChannel("")}>Сбросить все</button>
                {[
                  ...new Map(
                    rows
                      .flatMap((r) => [...r.publications, ...(r.targets || [])])
                      .map((c) => [c.channel, c]),
                  ).values(),
                ].map((c) => (
                  <label key={c.channel}>
                    <PostingSocialIcon kind={c.kind} />
                    <span>{c.channel}</span>
                    <input
                      type="checkbox"
                      checked={channel === c.channel}
                      onChange={() => {
                        setChannel(channel === c.channel ? "" : c.channel);
                        setPage(1);
                      }}
                    />
                  </label>
                ))}
              </div>
            </section>
            <section>
              <h4>Поиск по ID поста</h4>
              <input
                className="input"
                placeholder="ID поста или текст"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(1);
                }}
              />
              <button
                className="posting-outline posting-export"
                onClick={exportRows}
              >
                <Download size={20} />
                Экспортировать посты
              </button>
            </section>
          </aside>
        )}
      </div>
    </div>
  );
}
