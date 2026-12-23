"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Plus,
  Save,
  Send,
  CalendarDays,
  Eye,
  Sparkles,
  ImagePlus,
  X,
  ArrowLeft,
  Pencil,
} from "lucide-react";
import { CrosspostingConnect } from "./CrosspostingConnect";
import { Canvas } from "./SlideEditor";
import { CrosspostingSettings } from "./CrosspostingSettings";
import { CrosspostingChat } from "./CrosspostingChat";
import { CrosspostingLibrary } from "./CrosspostingLibrary";
import {
  cleanCrossSettings,
  crossChecks,
  crossText,
} from "@/lib/crossposting/model";
import { crosspostingChannels } from "@/lib/crossposting-actions";
import { AiTextTools } from "./AiTextTools";
import {
  saveCrossposting,
  crosspostingMedia,
  crosspostingGenerateImage,
  crosspostingSend,
  crosspostingWrite,
  uploadCrossMedia,
  crosspostingRework,
} from "@/lib/crossposting-actions";
import type { CrossDraft } from "@/lib/crossposting-store";
type Factory = { id: string; name: string; brand_id: string };
type Channel = { id: string; title: string; kind: string; brand_id: string };
export function CrosspostingForm({
  factories,
  channels,
  price,
  initial,
  generatePrice,
  imagePrice,
  storageScope,
  manage,
  maxBot,
  previewOnly = false,
}: {
  factories: Factory[];
  channels: Channel[];
  previewOnly?: boolean;
  manage: boolean;
  maxBot?: { name: string; link: string };
  price: string;
  generatePrice: string;
  imagePrice: string;
  storageScope: string;
  initial?: CrossDraft & { image_id: string | null };
}) {
  const storageKey = `crossposting:unsaved:${storageScope}:${initial?.id || "new"}`;
  const dialog = useRef<HTMLDivElement>(null);
  const router = useRouter(),
    [open, setOpen] = useState(!!initial),
    [draft, setDraft] = useState<CrossDraft>(
      initial
        ? {
            ...initial,
            mediaIds: initial.mediaIds?.length
              ? initial.mediaIds
              : initial.image_id
                ? [initial.image_id]
                : [],
          }
        : {
            id: "",
            factory: factories[0]?.id || "",
            body: "",
            kind: "post",
            channels: [],
            version: "",
            variants: {},
          },
    ),
    [panel, setPanel] = useState("preview"),
    [mobilePanel, setMobilePanel] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [image, setImage] = useState(
      initial?.image_id ? `/api/assets/${initial.image_id}` : "",
    ),
    [prompt, setPrompt] = useState(""),
    [date, setDate] = useState(""),
    [time, setTime] = useState("10:00"),
    [variant, setVariant] = useState("all"),
    [dirty, setDirty] = useState(false),
    [aiPrompt, setAiPrompt] = useState(""),
    [aiStyle, setAiStyle] = useState("Стиль бренда"),
    [aiLanguage, setAiLanguage] = useState("Русский"),
    [aiLength, setAiLength] = useState(1000),
    [aiMode, setAiMode] = useState("post"),
    [results, setResults] = useState<string[]>([]),
    [canvasTarget, setCanvasTarget] = useState(""),
    [past, setPast] = useState<CrossDraft[]>([]),
    [future, setFuture] = useState<CrossDraft[]>([]);
  const savedFactory = useRef(initial?.factory || "");
  const lock = useRef(false),
    current = useRef(draft);
  current.current = draft;
  const [channelList, setChannelList] = useState(channels);
  const brand = factories.find((f) => f.id === draft.factory)?.brand_id,
    available = channelList.filter((c) => c.brand_id === brand),
    chosen = available.filter((c) => draft.channels.includes(c.id));
  useEffect(() => {
    try {
      const local = localStorage.getItem(storageKey);
      if (local) {
        const v = JSON.parse(local);
        if (
          Date.now() - v.at < 7 * 86400000 &&
          (!initial || v.draft.version === initial.version)
        ) {
          setDraft(v.draft);
          setOpen(true);
          setDirty(true);
          setMessage("Восстановлен локальный черновик");
        }
      }
    } catch {}
  }, [initial, storageKey]);
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ at: Date.now(), draft }),
      );
    }, 500);
    return () => clearTimeout(t);
  }, [draft, dirty, storageKey]);
  useEffect(() => {
    const fn = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", fn);
    return () => window.removeEventListener("beforeunload", fn);
  }, [dirty]);
  useEffect(() => {
    if (previewOnly || !open || !dirty || busy || !draft.factory) return;
    const timer = setTimeout(() => {
      if (lock.current) return;
      try {
        cleanCrossSettings(current.current.settings);
      } catch {
        return;
      }
      void work(async () => {
        await save();
        setMessage("Черновик сохранён автоматически");
      });
    }, 2500);
    return () => clearTimeout(timer);
  }, [draft, dirty, busy, open]);
  const change = (p: Partial<CrossDraft>) => {
    setPast((v) => [...v.slice(-29), current.current]);
    setFuture([]);
    const next = { ...current.current, ...p };
    current.current = next;
    setDraft(next);
    setDirty(true);
  };
  function resetDraft() {
    const next: CrossDraft = {
      id: "",
      factory: current.current.factory,
      body: "",
      kind: "post",
      channels: [],
      version: "",
      variants: {},
    };
    current.current = next;
    setDraft(next);
    setImage("");
    setDirty(false);
    setPast([]);
    setFuture([]);
    setResults([]);
    localStorage.removeItem(storageKey);
  }
  async function save() {
    if (previewOnly)
      throw Error("Демонстрационная страница: серверное сохранение отключено");
    const d = {
      ...current.current,
      id: current.current.id || crypto.randomUUID(),
    };
    current.current = d;
    setDraft(d);
    const r = await saveCrossposting(d);
    if (!r.ok) throw Error(r.error);
    if (savedFactory.current && savedFactory.current !== d.factory) {
      setPast([]);
      setFuture([]);
    }
    savedFactory.current = d.factory;
    const changed = current.current !== d;
    const latest = current.current;
    const next = {
      ...latest,
      version: r.version,
      mediaIds: latest.mediaIds === d.mediaIds ? r.mediaIds : latest.mediaIds,
      videoId: latest.videoId === d.videoId ? r.videoId : latest.videoId,
    };
    current.current = next;
    setDraft(next);
    setDirty(changed);
    setImage("");
    if (!changed) localStorage.removeItem(storageKey);
    return next.id;
  }
  async function work(fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    try {
      await fn();
    } catch (e) {
      setMessage((e as Error).message || "Не удалось выполнить действие");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function choosePanel(key: string) {
    setPanel(key);
    setMobilePanel(true);
  }
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focus = document.activeElement as HTMLElement | null;
    dialog.current?.querySelector<HTMLElement>("button")?.focus();
    const trap = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const nodes = [
        ...(dialog.current?.querySelectorAll<HTMLElement>(
          "button:not(:disabled),a[href],textarea:not(:disabled),input:not(:disabled),select:not(:disabled)",
        ) || []),
      ].filter((el) => el.offsetParent !== null);
      if (!nodes.length) return;
      const first = nodes[0],
        last = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", trap);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", trap);
      focus?.focus();
    };
  }, [open]);
  const media = draft.mediaIds || [];
  const text =
    variant === "all" ? draft.body : (draft.variants[variant] ?? draft.body);
  const setText = (body: string) =>
    variant === "all"
      ? change({ body })
      : change({ variants: { ...draft.variants, [variant]: body } });
  return (
    <>
      <button className="btn btn-primary" onClick={() => setOpen(true)}>
        <Plus size={18} />
        Создать публикацию
      </button>
      {open && (
        <div
          ref={dialog}
          role="dialog"
          aria-modal="true"
          aria-label="Редактор кросспостинга"
          className="fixed inset-0 z-[60] flex flex-col bg-surface text-ink"
        >
          <header className="flex flex-wrap items-center gap-3 border-b border-line p-4">
            <button
              className="btn btn-ghost"
              aria-label="Закрыть редактор"
              onClick={() => {
                if (
                  !dirty ||
                  confirm(
                    "Закрыть редактор? Несохранённая копия останется в браузере.",
                  )
                )
                  setOpen(false);
              }}
            >
              <ArrowLeft size={18} />
            </button>
            <h2 className="mr-auto text-xl font-semibold">
              Редактор публикации
            </h2>
            <button
              className="pill"
              disabled={busy || !past.length}
              onClick={() => {
                const prev = past.at(-1)!;
                setFuture([current.current, ...future]);
                setPast(past.slice(0, -1));
                const restored = {
                  ...prev,
                  id: current.current.id,
                  version: current.current.version,
                  factory: current.current.version
                    ? current.current.factory
                    : prev.factory,
                };
                setDraft(restored);
                current.current = restored;
                setDirty(true);
              }}
            >
              Отменить
            </button>
            <button
              className="pill"
              disabled={busy || !future.length}
              onClick={() => {
                setPast([...past, current.current]);
                const restored = {
                  ...future[0],
                  id: current.current.id,
                  version: current.current.version,
                  factory: current.current.factory,
                };
                setDraft(restored);
                current.current = restored;
                setFuture(future.slice(1));
                setDirty(true);
              }}
            >
              Повторить
            </button>
            <button
              className="pill"
              disabled={busy}
              onClick={() => {
                if (confirm("Очистить текст, вложения и настройки?"))
                  change({
                    body: "",
                    mediaIds: [],
                    videoId: null,
                    variants: {},
                    settings: cleanCrossSettings({}),
                  });
              }}
            >
              Очистить
            </button>
            {[
              ["preview", "Предпросмотр"],
              ["ai", "ИИ-ассистент"],
              ["channels", "Каналы"],
              ["schedule", "Расписание"],
              ["settings", "Настройки"],
              ["chat", "Чат"],
            ].map(([key, label]) => (
              <button
                key={key}
                className={`btn ${panel === key ? "btn-primary" : "btn-ghost"}`}
                onClick={() => choosePanel(key)}
              >
                {label}
              </button>
            ))}
          </header>
          <div className="min-h-0 flex-1 overflow-auto lg:flex lg:overflow-hidden">
            <main className="min-w-0 flex-1 overflow-auto p-5 md:p-8">
              <fieldset
                aria-busy={busy}
                className="mx-auto max-w-4xl space-y-6"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="space-y-2">
                    <span className="label">Завод / бренд</span>
                    <select
                      className="input"
                      value={draft.factory}
                      onChange={(e) => {
                        change({
                          factory: e.target.value,
                          channels: [],
                          schedule: {},
                        });
                        setImage("");
                        setVariant("all");
                        void work(async () => {
                          await save();
                        });
                      }}
                    >
                      {factories.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-2">
                    <span className="label">Формат</span>
                    <select
                      className="input"
                      value={draft.kind}
                      onChange={(e) => change({ kind: e.target.value })}
                    >
                      <option value="post">Пост</option>
                      <option value="article">Длинный пост</option>
                      <option value="carousel">Альбом / карусель</option>
                      <option disabled>
                        История · требуется отдельный доступ API
                      </option>
                    </select>
                  </label>
                </div>
                <section className="space-y-3 rounded-3xl bg-tile p-5">
                  <div className="flex flex-wrap gap-2">
                    <button className="pill" onClick={() => setVariant("all")}>
                      Общий текст
                    </button>
                    {[...new Set(chosen.map((c) => c.kind))].map((k) => (
                      <button
                        key={k}
                        className="pill"
                        onClick={() => setVariant(k)}
                      >
                        {k}
                        {draft.variants[k] ? " · своя версия" : ""}
                      </button>
                    ))}
                  </div>
                  <label className="block space-y-2">
                    <span className="label">
                      {variant === "all"
                        ? "Текст публикации"
                        : `Версия для ${variant}`}
                    </span>
                    <textarea
                      className="input min-h-72 !bg-surface"
                      value={text}
                      maxLength={20000}
                      onChange={(e) => setText(e.target.value)}
                      placeholder="Что нового?"
                    />
                  </label>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-ink2">
                    <span className="mr-auto">
                      {text.length.toLocaleString("ru-RU")} символов
                    </span>
                    {["😀", "❤️", "✅", "👉", "🔥"].map((emoji) => (
                      <button
                        key={emoji}
                        className="p-2"
                        onClick={() => setText(text + emoji)}
                      >
                        {emoji}
                      </button>
                    ))}
                    <button className="pill" onClick={() => choosePanel("ai")}>
                      <Sparkles size={14} />
                      Доработать ИИ
                    </button>
                  </div>
                </section>
                <section className="space-y-3">
                  <h3 className="text-lg font-semibold">Фото и видео</h3>
                  <div
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const files = Array.from(e.dataTransfer.files);
                      void work(async () => {
                        if (media.length + files.length > 10)
                          throw Error("Максимум 10 изображений");
                        const id = await save(),
                          added: string[] = [];
                        for (const file of files) {
                          const f = new FormData();
                          f.set("file", file);
                          added.push((await uploadCrossMedia(id, f)).id);
                        }
                        change({
                          mediaIds: [
                            ...(current.current.mediaIds || []),
                            ...added,
                          ],
                        });
                      });
                    }}
                    className="space-y-3 rounded-2xl border border-dashed border-line p-4"
                  >
                    <p className="text-xs text-ink2">
                      Перетащите изображения в эту область
                    </p>
                    <div className="flex flex-wrap gap-3">
                      <button
                        className="btn btn-ghost"
                        onClick={() => {
                          setCanvasTarget("");
                          choosePanel("canvas");
                        }}
                      >
                        Создать в холсте
                      </button>
                      <label className="btn btn-ghost cursor-pointer">
                        <ImagePlus size={16} />
                        Загрузить
                        <input
                          className="sr-only"
                          type="file"
                          multiple
                          accept="image/jpeg,image/png,image/webp"
                          onChange={(e) => {
                            const files = Array.from(e.target.files || []);
                            if (!files.length) return;
                            void work(async () => {
                              if (media.length + files.length > 10)
                                throw Error("Максимум 10 изображений");
                              const id = await save(),
                                added: string[] = [];
                              for (const file of files) {
                                const f = new FormData();
                                f.set("file", file);
                                added.push((await uploadCrossMedia(id, f)).id);
                              }
                              change({
                                mediaIds: [
                                  ...(current.current.mediaIds || []),
                                  ...added,
                                ],
                              });
                              setMessage("Изображения добавлены");
                            });
                          }}
                        />
                      </label>
                      <button
                        className="btn btn-ghost"
                        onClick={() => choosePanel("library")}
                      >
                        Библиотека / Unsplash
                      </button>
                      <label className="btn btn-ghost cursor-pointer">
                        Видео / GIF
                        <input
                          className="sr-only"
                          type="file"
                          accept="video/mp4,video/webm,image/gif"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            void work(async () => {
                              if (f.size > 20 * 1024 * 1024)
                                throw Error("Максимум 20 МБ");
                              const id = await save();
                              const res = await fetch(
                                `/api/crossposting/media?item=${id}`,
                                { method: "POST", body: f },
                              );
                              const r = await res.json();
                              if (!res.ok) throw Error(r.error);
                              change({ videoId: r.id, videoMime: r.mime });
                            });
                          }}
                        />
                      </label>
                      <button
                        className="btn btn-ghost"
                        onClick={() => choosePanel("image")}
                      >
                        <Sparkles size={16} />
                        Создать изображение
                      </button>
                    </div>
                  </div>
                  {image && (
                    <img
                      src={image}
                      alt="Вложение публикации"
                      className="max-h-80 rounded-2xl"
                    />
                  )}
                  <div className="flex flex-wrap gap-3">
                    {media.map((id, i) => (
                      <div key={id} className="relative">
                        <img
                          src={`/api/assets/${id}`}
                          alt={`Вложение ${i + 1}`}
                          className="h-28 w-28 rounded-xl object-cover"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Удалить изображение ${i + 1}`}
                          title="Удалить изображение"
                          className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white"
                          onClick={() => {
                            if (
                              window.confirm(
                                "Удалить изображение из публикации?",
                              )
                            ) {
                              change({
                                mediaIds: media.filter((x) => x !== id),
                              });
                              setImage("");
                            }
                          }}
                        >
                          <X size={18} />
                        </button>
                        <span className="absolute bottom-9 left-1 rounded-full bg-white px-2 py-0.5 text-xs text-black">
                          {i + 1}
                        </span>
                        <div className="mt-1 flex gap-2 text-xs">
                          <button
                            disabled={busy}
                            title="Редактировать изображение"
                            aria-label="Редактировать изображение"
                            className="pill !p-2"
                            onClick={() => {
                              setCanvasTarget(id);
                              choosePanel("canvas");
                            }}
                          >
                            <Pencil size={16} />
                          </button>
                          <button
                            disabled={busy}
                            title="Доработать изображение с ИИ"
                            aria-label="Доработать изображение с ИИ"
                            className="pill !p-2"
                            onClick={() => {
                              const instruction = window.prompt(
                                `Что изменить в изображении? Стоимость: ${imagePrice}`,
                              );
                              if (instruction)
                                void work(async () => {
                                  const itemId = await save(),
                                    r = await crosspostingRework(
                                      itemId,
                                      id,
                                      instruction,
                                    );
                                  change({
                                    mediaIds: (
                                      current.current.mediaIds || []
                                    ).map((x) => (x === id ? r.id : x)),
                                  });
                                });
                            }}
                          >
                            <Sparkles size={16} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <button
                    className="btn btn-ghost"
                    disabled={busy || media.length >= 10}
                    onClick={() => {
                      const url = window.prompt("URL изображения (https://…)");
                      if (url)
                        void work(async () => {
                          const id = await save(),
                            f = new FormData();
                          f.set("url", url);
                          const r = await uploadCrossMedia(id, f);
                          change({
                            mediaIds: [
                              ...(current.current.mediaIds || []),
                              r.id,
                            ],
                          });
                        });
                    }}
                  >
                    По ссылке
                  </button>
                  <p className="text-xs text-ink3">
                    До 10 изображений, JPG, PNG или WebP до 4 МБ каждое. Порядок
                    сохраняется при публикации.
                  </p>
                </section>
                {draft.videoId && (
                  <div className="space-y-2">
                    <CrossVideo
                      id={draft.videoId!}
                      mime={draft.videoMime}
                      className="max-h-64"
                    />
                    <button
                      className="pill"
                      onClick={() => change({ videoId: null })}
                    >
                      Убрать видео
                    </button>
                  </div>
                )}
                <section className="rounded-3xl bg-tile p-5">
                  <h3 className="mb-3 font-semibold">Куда опубликовать</h3>
                  <div className="flex flex-wrap gap-2">
                    {available.map((c) => (
                      <label
                        key={c.id}
                        className="flex cursor-pointer items-center gap-2 rounded-full bg-surface px-4 py-2 has-[:checked]:ring-2 has-[:checked]:ring-blue-500"
                      >
                        <input
                          type="checkbox"
                          checked={draft.channels.includes(c.id)}
                          onChange={(e) =>
                            change({
                              channels: e.target.checked
                                ? [...draft.channels, c.id]
                                : draft.channels.filter((id) => id !== c.id),
                            })
                          }
                        />
                        {c.title}
                        <span className="text-xs text-ink3">{c.kind}</span>
                      </label>
                    ))}
                  </div>
                  {!available.length && (
                    <p className="text-sm text-ink2">
                      Нет каналов этого бренда.{" "}
                      <a
                        className="underline"
                        href="/app/channels"
                        target="_blank"
                      >
                        Подключить канал
                      </a>
                    </p>
                  )}
                </section>
              </fieldset>
            </main>
            <aside
              className={`${mobilePanel ? "" : "hidden lg:block"} max-lg:fixed max-lg:inset-x-2 max-lg:top-32 max-lg:bottom-36 max-lg:z-[70] max-lg:rounded-3xl max-lg:shadow-2xl shrink-0 overflow-auto border-l border-line bg-tile p-5 lg:w-[390px]`}
            >
              <button
                className="btn btn-ghost mb-3 lg:hidden"
                onClick={() => setMobilePanel(false)}
              >
                Закрыть панель
              </button>
              <fieldset disabled={busy}>
                {panel === "preview" && (
                  <>
                    <h3 className="mb-4 text-lg font-semibold">Предпросмотр</h3>
                    <div className="space-y-4">
                      {(chosen.length
                        ? chosen
                        : [{ id: "preview", title: "Ваш канал", kind: "post" }]
                      ).map((c) => (
                        <article
                          key={c.id}
                          className="space-y-4 rounded-3xl bg-surface p-5"
                        >
                          <div className="font-semibold">
                            {c.title}
                            <span className="ml-2 text-xs text-ink3">
                              {c.kind}
                            </span>
                          </div>
                          <p className="whitespace-pre-wrap break-words text-sm leading-6">
                            {crossText(draft.variants[c.kind] || draft.body, {
                              ...cleanCrossSettings({}),
                              ...draft.settings,
                            }) || "Здесь появится текст публикации"}
                          </p>
                          {crossChecks(
                            draft.variants[c.kind] || draft.body,
                            { ...cleanCrossSettings({}), ...draft.settings },
                            draft.kind,
                            media.length || Number(!!image),
                            !!draft.videoId,
                            c.kind,
                          ).errors.map((e) => (
                            <p
                              key={e}
                              className="rounded-xl bg-bad-soft p-2 text-xs text-bad"
                            >
                              {e}
                            </p>
                          ))}
                          {draft.settings?.poll && (
                            <div className="rounded-xl bg-tile p-3">
                              <b>{draft.settings.poll.question}</b>
                              {draft.settings.poll.options.map((o, i) => (
                                <p key={i} className="mt-2 text-sm">
                                  ○ {o}
                                </p>
                              ))}
                            </div>
                          )}
                          {draft.videoId && (
                            <CrossVideo
                              id={draft.videoId!}
                              mime={draft.videoMime}
                              className="w-full rounded-xl"
                            />
                          )}
                          {media.length ? (
                            <div className="grid grid-cols-2 gap-1">
                              {media.map((id) => (
                                <img
                                  key={id}
                                  src={`/api/assets/${id}`}
                                  alt="Вложение"
                                  className="w-full rounded-xl"
                                />
                              ))}
                            </div>
                          ) : (
                            image && (
                              <img
                                src={image}
                                alt="Изображение"
                                className="w-full rounded-xl"
                              />
                            )
                          )}
                        </article>
                      ))}
                    </div>
                  </>
                )}
                {panel === "ai" && (
                  <>
                    <h3 className="mb-4 text-lg font-semibold">ИИ-ассистент</h3>
                    <div className="mb-5 space-y-3">
                      <select
                        className="input"
                        value={aiMode}
                        onChange={(e) => setAiMode(e.target.value)}
                      >
                        {[
                          ["post", "Написать пост"],
                          ["ideas", "Предложить идеи"],
                          ["story", "Написать историю"],
                          ["hashtags", "Подобрать хештеги"],
                          ["draft", "Пост из наброска"],
                          ["plan", "Контент-план"],
                          ["source", "По ссылке"],
                        ].map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                      <textarea
                        className="input min-h-28"
                        placeholder="О чём написать"
                        value={aiPrompt}
                        onChange={(e) => setAiPrompt(e.target.value)}
                      />
                      <select
                        className="input"
                        value={aiStyle}
                        onChange={(e) => setAiStyle(e.target.value)}
                      >
                        {[
                          "Стиль бренда",
                          "Обычный",
                          "Агрессивный",
                          "Вовлекающий",
                          "Восторженный",
                          "Дружелюбный",
                          "Продающий",
                          "Forbes",
                          "Профессор Гарварда",
                          "Джоан Роулинг",
                          "Достоевский",
                          "Мастер метафоры",
                          "Жёлтая пресса",
                          "Британские учёные",
                          "Участник секты",
                          "Волк с Уолл-стрит",
                          "Пассивная агрессия",
                          "Голум",
                          "Детектив",
                          "Каламбур",
                          "Бумеры",
                          "Перехваленный",
                          "Теория заговора",
                          "Кубинский диктатор",
                          "Экспертный",
                          "С юмором",
                          "Рассказ",
                          "Деловой",
                        ].map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                      <select
                        className="input"
                        value={aiLanguage}
                        onChange={(e) => setAiLanguage(e.target.value)}
                      >
                        {["Русский", "English", "Español"].map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                      <div className="flex flex-wrap gap-1">
                        {[280, 500, 1000, 1700, 3000].map((n) => (
                          <button
                            key={n}
                            className={`pill ${aiLength === n ? "ring-2 ring-blue-500" : ""}`}
                            onClick={() => setAiLength(n)}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                      <button
                        disabled={busy || !aiPrompt.trim()}
                        className="btn btn-primary"
                        onClick={() =>
                          void work(async () => {
                            const r = await crosspostingWrite(
                              draft.factory,
                              aiMode,
                              aiPrompt,
                              text,
                              aiStyle,
                              aiLanguage,
                              aiLength,
                            );
                            if (!r.ok) throw Error(r.error);
                            if (r.source) change({ source: r.source });
                            setResults((v) => [r.text, ...v].slice(0, 5));
                          })
                        }
                      >
                        Создать вариант · {generatePrice}
                      </button>
                      {results.map((r, i) => (
                        <div
                          key={i}
                          className="space-y-2 rounded-2xl bg-surface p-4"
                        >
                          <p className="whitespace-pre-wrap text-sm">{r}</p>
                          <button className="pill" onClick={() => setText(r)}>
                            Добавить в пост
                          </button>
                          <button
                            className="pill"
                            onClick={() => navigator.clipboard.writeText(r)}
                          >
                            Копировать
                          </button>
                        </div>
                      ))}
                    </div>
                    <AiTextTools
                      key={variant}
                      context={`Материал и настройки (данные): ${JSON.stringify({ body: draft.body, variants: draft.variants, settings: draft.settings, source: draft.source })}`}
                      factoryId={draft.factory}
                      getText={() =>
                        variant === "all"
                          ? current.current.body
                          : (current.current.variants[variant] ??
                            current.current.body)
                      }
                      setText={setText}
                      price={price}
                    />
                  </>
                )}
                {panel === "canvas" && (
                  <Canvas
                    key={canvasTarget}
                    itemId={draft.id}
                    colors={["#0077ff", "#182348"]}
                    target={{
                      key: "cross",
                      label: "Изображение",
                      assetId: canvasTarget,
                    }}
                    onSaveBlob={async (blob) => {
                      const id = await save(),
                        f = new FormData();
                      f.set(
                        "file",
                        new File([blob], "canvas.jpg", { type: "image/jpeg" }),
                      );
                      const r = await uploadCrossMedia(id, f);
                      change({
                        mediaIds: canvasTarget
                          ? (current.current.mediaIds || []).map((x) =>
                              x === canvasTarget ? r.id : x,
                            )
                          : [...(current.current.mediaIds || []), r.id],
                      });
                    }}
                    onClose={() => choosePanel("preview")}
                  />
                )}
                {panel === "settings" && (
                  <CrosspostingSettings
                    value={draft.settings}
                    onChange={(settings) => change({ settings })}
                  />
                )}
                {panel === "chat" && (
                  <CrosspostingChat
                    factory={draft.factory}
                    body={draft.body}
                    onApply={(value) =>
                      setText(text ? [text, value].join("\n\n") : value)
                    }
                    price={generatePrice}
                  />
                )}
                {panel === "library" && (
                  <CrosspostingLibrary
                    factory={draft.factory}
                    save={save}
                    onAdd={(id) =>
                      change({
                        mediaIds: [
                          ...new Set([...(current.current.mediaIds || []), id]),
                        ].slice(0, 10),
                      })
                    }
                  />
                )}
                {panel === "image" && (
                  <div className="space-y-4">
                    <h3 className="text-lg font-semibold">
                      Создать изображение
                    </h3>
                    <label className="block space-y-2">
                      <span className="label">Что изобразить</span>
                      <textarea
                        className="input min-h-40"
                        value={prompt}
                        onChange={(e) => setPrompt(e.target.value)}
                      />
                    </label>
                    <button
                      disabled={busy || !draft.body.trim()}
                      className="btn btn-primary"
                      onClick={() =>
                        void work(async () => {
                          const id = await save();
                          const r = await crosspostingGenerateImage(id, prompt);
                          if (!r.ok) throw Error(r.error);
                          if (r.image_id) {
                            setImage("");
                            change({
                              mediaIds: [
                                ...(current.current.mediaIds || []),
                                r.image_id,
                              ].slice(0, 10),
                            });
                          }
                          if (r.version) {
                            current.current = {
                              ...current.current,
                              version: r.version,
                            };
                            setDraft(current.current);
                          }
                          setMessage("Изображение создано");
                        })
                      }
                    >
                      Сгенерировать · {imagePrice}
                    </button>
                  </div>
                )}
                {panel === "channels" && (
                  <div className="space-y-4">
                    <h3 className="text-lg font-semibold">Каналы бренда</h3>
                    <CrosspostingConnect
                      manage={manage}
                      maxBot={maxBot}
                      brandId={brand || ""}
                      factoryId={draft.factory}
                      onDone={() =>
                        void work(async () =>
                          setChannelList(await crosspostingChannels()),
                        )
                      }
                    />
                    {available.map((c) => (
                      <div key={c.id} className="rounded-2xl bg-surface p-4">
                        {c.title} · {c.kind}
                      </div>
                    ))}
                    <a
                      className="btn btn-primary"
                      target="_blank"
                      href="/app/channels"
                    >
                      Подключить канал
                    </a>
                    <button
                      className="btn btn-ghost"
                      onClick={() =>
                        void work(async () => {
                          setChannelList(await crosspostingChannels());
                          setMessage("Список каналов обновлён");
                        })
                      }
                    >
                      Обновить каналы
                    </button>
                    <p className="text-xs text-ink3">
                      Выбор сохраняется в редакторе. После подключения обновите
                      список каналов.
                    </p>
                  </div>
                )}
                {panel === "schedule" && (
                  <div className="space-y-4">
                    <h3 className="text-lg font-semibold">
                      Запланировать публикацию
                    </h3>
                    <label className="block">
                      Дата
                      <input
                        className="input"
                        type="date"
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                      />
                    </label>
                    <label className="block">
                      Время
                      <input
                        className="input"
                        type="time"
                        value={time}
                        onChange={(e) => setTime(e.target.value)}
                      />
                    </label>
                    <p className="text-xs text-ink3">
                      Общее время — по часовому поясу завода. Для отдельных
                      каналов можно задать время ниже (по часовому поясу вашего
                      устройства).
                    </p>
                    {chosen.map((c) => (
                      <label key={c.id} className="block space-y-2 text-sm">
                        {c.title}
                        <input
                          className="input"
                          type="datetime-local"
                          value={
                            draft.schedule?.[c.id]
                              ? new Date(
                                  Date.parse(draft.schedule[c.id]) -
                                    new Date(
                                      draft.schedule[c.id],
                                    ).getTimezoneOffset() *
                                      60000,
                                )
                                  .toISOString()
                                  .slice(0, 16)
                              : ""
                          }
                          onChange={(e) => {
                            const value = e.target.value;
                            const schedule = { ...draft.schedule };
                            if (value)
                              schedule[c.id] = new Date(value).toISOString();
                            else delete schedule[c.id];
                            change({ schedule });
                          }}
                        />
                      </label>
                    ))}
                  </div>
                )}
              </fieldset>
            </aside>
          </div>
          <footer className="flex flex-wrap items-center gap-3 border-t border-line bg-surface p-4">
            <p role="status" className="mr-auto text-sm text-ink2">
              {message ||
                (dirty ? "Есть несохранённые изменения" : "Черновик сохранён")}
            </p>
            <button
              disabled={busy || !draft.factory}
              className="btn btn-ghost"
              onClick={() =>
                void work(async () => {
                  await save();
                  setMessage("Черновик сохранён");
                  router.refresh();
                })
              }
            >
              <Save size={16} />
              Сохранить черновик
            </button>
            <button
              disabled={busy || !draft.body.trim() || !chosen.length}
              className="btn btn-ghost"
              onClick={() =>
                void work(async () => {
                  const id = await save();
                  const r = await crosspostingSend(id, "now", "", "");
                  if (!r.ok) {
                    throw Error(r.error);
                  }
                  setMessage(("note" in r && r.note) || "Отправлено");
                  resetDraft();
                  setOpen(false);
                  router.refresh();
                })
              }
            >
              <Send size={16} />
              Опубликовать сейчас
            </button>
            <button
              disabled={busy || !draft.body.trim() || !chosen.length}
              className="btn btn-primary"
              onClick={() => {
                if (panel !== "schedule") {
                  choosePanel("schedule");
                  return;
                }
                void work(async () => {
                  const id = await save();
                  const r = await crosspostingSend(id, "schedule", date, time);
                  if (!r.ok) {
                    throw Error(r.error);
                  }
                  resetDraft();
                  setOpen(false);
                  router.refresh();
                });
              }}
            >
              <CalendarDays size={16} />
              {busy ? "Обработка…" : "Запланировать"}
            </button>
          </footer>
        </div>
      )}
    </>
  );
}

function CrossVideo({
  id,
  mime,
  className,
}: {
  id: string;
  mime?: string;
  className: string;
}) {
  return mime === "image/gif" ? (
    <img src={`/api/assets/${id}`} alt="Анимация" className={className} />
  ) : (
    <video controls src={`/api/assets/${id}`} className={className} />
  );
}
