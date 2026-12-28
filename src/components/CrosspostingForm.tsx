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
  Upload,
  Settings2,
  Clock,
  Smile,
  FileText,
  Hash,
  CircleHelp,
  ChevronLeft,
  Undo2,
  Redo2,
  Eraser,
  Link2,
  Palette,
  PaintBucket,
  Settings,
  Images,
  Circle,
  ArrowUpWideNarrow,
  ArrowUp,
  Heart,
  MessageCircle,
  Share2,
  Check,
  MessageSquare,
  Forward,
} from "lucide-react";
import { CrosspostingAiCatalog } from "./CrosspostingAiCatalog";
import { PostingSocialIcon } from "./PostingSocialIcon";
import { crosspostingDraftList } from "@/lib/crossposting-actions";
import { crosspostingPreferences } from "@/lib/crossposting-actions";
import type { CrossRow } from "@/lib/crossposting/list";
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
import { uploadCrossFiles } from "@/lib/crossposting/upload-client";
import type { CrossDraft } from "@/lib/crossposting-store";
type Factory = { id: string; name: string; brand_id: string };
type Channel = {
  id: string;
  title: string;
  kind: string;
  brand_id: string;
  avatar?: string;
};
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
  drafts = [],
  openRequest,
  onOpenChange,
  previewCards,
}: {
  previewCards?: import("@/lib/crossposting/model").AiCard[];
  drafts?: CrossRow[];
  openRequest?: { panel: string; serial: number };
  onOpenChange?: (value: boolean) => void;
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
  const uploadInput = useRef<HTMLInputElement>(null);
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
    [panel, setPanel] = useState(""),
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
  const [previewChannel, setPreviewChannel] = useState("");
  const savedFactory = useRef(initial?.factory || "");
  const [draftRows, setDraftRows] = useState(drafts);
  const [aiTool, setAiTool] = useState(false),
    [draftOldest, setDraftOldest] = useState(false);
  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);
  useEffect(() => {
    if (openRequest) {
      setOpen(true);
      setPanel(openRequest.panel);
    }
  }, [openRequest]);
  const workIdle = useRef<Promise<void>>(Promise.resolve());
  const lock = useRef(false),
    current = useRef(draft);
  current.current = draft;
  const [channelList, setChannelList] = useState(channels);
  const brand = factories.find((f) => f.id === draft.factory)?.brand_id,
    available = channelList.filter((c) => c.brand_id === brand),
    chosen = available.filter((c) => draft.channels.includes(c.id));
  const activePreview =
    chosen.find((c) => c.id === previewChannel) || chosen[0];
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
    let release!: () => void;
    workIdle.current = new Promise<void>((resolve) => {
      release = resolve;
    });
    setBusy(true);
    setMessage("");
    try {
      await fn();
    } catch (e) {
      setMessage((e as Error).message || "Не удалось выполнить действие");
    } finally {
      lock.current = false;
      release();
      setBusy(false);
    }
  }
  async function addFiles(files: File[]) {
    if (!files.length) return;
    while (lock.current) await workIdle.current;
    await work(async () => {
      const motion = (f: File) =>
        f.type.startsWith("video/") ||
        f.type === "image/gif" ||
        /\.(mp4|webm|gif)$/i.test(f.name);
      if (files.filter(motion).length > 1)
        throw Error("Добавьте одно видео или GIF");
      if (
        (current.current.mediaIds?.length || 0) +
          files.filter((f) => !motion(f)).length >
        10
      )
        throw Error("Максимум 10 изображений");
      if (files.some(motion) && files.some((f) => !motion(f)))
        throw Error("Добавьте одно видео или несколько изображений");
      if (
        (files.some(motion) && current.current.mediaIds?.length) ||
        (files.some((f) => !motion(f)) && current.current.videoId)
      )
        throw Error(
          "Уберите текущее вложение: для одной публикации выберите видео или изображения",
        );
      await uploadCrossFiles(files, {
        save,
        attach: (result) => {
          if (result.mime.startsWith("image/") && result.mime !== "image/gif")
            change({
              mediaIds: [...(current.current.mediaIds || []), result.id],
            });
          else change({ videoId: result.id, videoMime: result.mime });
        },
      });
      setMessage("Вложения добавлены и сохранены");
    });
  }
  function choosePanel(key: string) {
    if (key === "drafts" && !previewOnly)
      crosspostingDraftList()
        .then(setDraftRows)
        .catch(() => setMessage("Не удалось обновить черновики"));
    setPanel(key);
    setMobilePanel(true);
  }
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;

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
      <button
        hidden={!!onOpenChange}
        className="btn btn-primary posting-launch"
        onClick={() => setOpen(true)}
      >
        <Plus size={18} />
        Создать публикацию
      </button>
      {open && (
        <div
          ref={dialog}
          role="dialog"
          aria-modal="true"
          aria-label="Редактор кросспостинга"
          className={`posting-editor ${panel ? "posting-has-panel" : ""}`}
        >
          <header className="posting-editor-header">
            <h2>Новый пост</h2>
            <button
              className={`posting-header-link ${panel === "preview" ? "active" : ""}`}
              disabled={!text.trim() && !media.length && !draft.videoId}
              onClick={() => choosePanel("preview")}
            >
              <Eye size={20} />
              Предпросмотр
            </button>
            <button
              className={`posting-header-link ${panel === "drafts" ? "active" : ""}`}
              onClick={() => choosePanel("drafts")}
            >
              <Pencil size={20} />
              Черновики
            </button>
            <button
              className="posting-editor-close"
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
              <X size={22} />
            </button>
          </header>
          <div className="posting-editor-body">
            <main className="posting-editor-main">
              <fieldset aria-busy={busy} className="posting-editor-fields">
                <section className="posting-text-box">
                  <div
                    className={`posting-variant-tabs ${chosen.length ? "" : "posting-hidden"}`}
                  >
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
                    <span className="sr-only">
                      {variant === "all"
                        ? "Текст публикации"
                        : `Версия для ${variant}`}
                    </span>
                    <textarea
                      className="posting-text-input"
                      value={text}
                      maxLength={20000}
                      onChange={(e) => setText(e.target.value)}
                      placeholder="Что нового?"
                    />
                  </label>
                  <div className="posting-text-toolbar">
                    <div className="posting-text-icons">
                      <button
                        title="Добавить эмодзи"
                        onClick={() => setText(text + " 😀")}
                      >
                        <Smile size={22} />
                      </button>
                      <button
                        title="Выбрать черновик"
                        onClick={() => choosePanel("drafts")}
                      >
                        <FileText size={22} />
                      </button>
                      <button
                        title="Подобрать хештеги"
                        onClick={() => {
                          setAiMode("hashtags");
                          setAiTool(true);
                          choosePanel("ai");
                        }}
                      >
                        <Hash size={22} />
                      </button>
                      <button
                        title="Формат и настройки текста"
                        onClick={() => choosePanel("parameters")}
                      >
                        <span className="posting-type-icon">Т</span>
                      </button>
                    </div>
                    <div className="posting-text-actions">
                      <button
                        className={`posting-mini ${panel === "ai" ? "active" : ""}`}
                        onClick={() => {
                          setAiTool(false);
                          choosePanel("ai");
                        }}
                      >
                        <img
                          className="posting-openai-logo"
                          src="/posting-icons/openai.svg"
                          alt=""
                          width={22}
                          height={22}
                        />
                        Чат GPT
                      </button>
                      <button
                        className="posting-mini posting-generate"
                        disabled={!text.trim()}
                        onClick={() => choosePanel("image")}
                      >
                        <ImagePlus size={21} />
                        Создать изображение
                      </button>
                      <span className="posting-char-count">
                        А {text.length}
                      </span>
                    </div>
                  </div>
                </section>
                {panel && panel !== "settings" && panel !== "parameters" && (
                  <div className="posting-quick-prompt">
                    <input
                      value={aiPrompt}
                      onChange={(e) => setAiPrompt(e.target.value)}
                      placeholder="Напиши мне про..."
                    />
                    <button
                      aria-label="Открыть настройки генерации"
                      onClick={() => {
                        setAiTool(true);
                        choosePanel("ai");
                      }}
                    >
                      <Pencil size={20} />
                    </button>
                    <button
                      aria-label="Написать пост"
                      disabled={!aiPrompt.trim() || busy}
                      onClick={() =>
                        void work(async () => {
                          const r = await crosspostingWrite(
                            draft.factory,
                            "post",
                            aiPrompt,
                            text,
                            aiStyle,
                            aiLanguage,
                            aiLength,
                          );
                          if (!r.ok) throw Error(r.error);
                          setResults((v) => [r.text, ...v].slice(0, 5));
                          setText(r.text);
                          setMessage("Текст добавлен в публикацию");
                          setAiTool(true);
                          choosePanel("ai");
                        })
                      }
                    >
                      <ArrowUp size={18} />
                    </button>
                  </div>
                )}
                <section className="posting-media-section">
                  <h3 className="text-lg font-semibold">Фото и видео</h3>
                  <div
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      void addFiles(Array.from(e.dataTransfer.files));
                    }}
                    className={`posting-dropzone ${media.length ? "has-media" : ""}`}
                  >
                    <p
                      className="text-xs text-ink2"
                      role="button"
                      tabIndex={0}
                      aria-label="Загрузить фото или видео"
                      onClick={() => uploadInput.current?.click()}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          uploadInput.current?.click();
                        }
                      }}
                    >
                      <Upload size={23} />
                      Перетащите фото, GIF или видео в это окно
                    </p>
                    <div className="posting-upload-tools">
                      <button
                        className="btn btn-ghost"
                        onClick={() => {
                          setCanvasTarget("");
                          choosePanel("canvas");
                        }}
                      >
                        <PaintBucket size={22} />
                        Создать в Холсте
                      </button>
                      <label className="btn btn-ghost cursor-pointer">
                        <Upload size={22} />
                        Загрузить
                        <input
                          ref={uploadInput}
                          className="sr-only"
                          type="file"
                          multiple
                          accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm"
                          onChange={(e) => {
                            const files = Array.from(e.target.files || []);
                            e.target.value = "";
                            void addFiles(files);
                          }}
                        />
                      </label>
                      <button
                        className="btn btn-ghost"
                        onClick={() => choosePanel("library")}
                      >
                        <img
                          className="posting-unsplash-logo"
                          src="/posting-icons/unsplash.svg"
                          alt=""
                          width={22}
                          height={22}
                        />
                        Unsplash
                      </button>
                      <button
                        className="btn btn-ghost"
                        onClick={() => choosePanel("image")}
                      >
                        <Sparkles size={16} />
                        Создать изображение
                      </button>
                      <button
                        className="btn btn-ghost"
                        disabled={busy || media.length >= 10}
                        onClick={() => {
                          const url = window.prompt(
                            "URL изображения (https://…)",
                          );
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
                        <Link2 size={22} />
                        По ссылке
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
                  <p className="posting-media-hint">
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
                    <p className="text-xs text-ink2">Видео MP4 и WebM до 20 МБ — ВКонтакте, Telegram и MAX. GIF — Telegram и MAX.</p>
                    <button
                      className="pill"
                      onClick={() => change({ videoId: null })}
                    >
                      Убрать видео
                    </button>
                  </div>
                )}
                <section className="posting-settings-shortcut">
                  <h3>Настройки поста</h3>
                  <button
                    className="posting-mini"
                    onClick={() => choosePanel("settings")}
                  >
                    <Settings size={22} />
                    Настройки поста
                  </button>
                  {panel === "settings" &&
                    draft.settings?.notifyPublished !== false && (
                      <p className="posting-notification-summary">
                        <Check size={20} />
                        Уведомлять о выходе поста
                      </p>
                    )}
                </section>
                <section className="posting-publish-time">
                  <div>
                    <h3>Время публикации</h3>
                    <button onClick={() => choosePanel("schedule")}>
                      <Clock size={21} />
                      Одновременно
                    </button>
                  </div>
                  {chosen.map((c) => (
                    <div key={c.id} className="posting-selected-channel">
                      <PostingSocialIcon kind={c.kind} />
                      <span>{c.title}</span>
                      <button onClick={() => choosePanel("schedule")}>
                        <Clock size={18} />
                        {draft.schedule?.[c.id]
                          ? new Date(draft.schedule[c.id]).toLocaleString(
                              "ru-RU",
                            )
                          : date
                            ? `${date} ${time}`
                            : "Сейчас"}
                      </button>
                      <button
                        aria-label={`Убрать ${c.title}`}
                        onClick={() =>
                          change({
                            channels: draft.channels.filter(
                              (id) => id !== c.id,
                            ),
                          })
                        }
                      >
                        <X size={17} />
                      </button>
                    </div>
                  ))}
                  <button
                    className="posting-add-channel"
                    onClick={() => choosePanel("channels")}
                  >
                    <span>
                      <Plus size={23} />
                    </span>
                    Добавить паблик
                  </button>
                </section>
              </fieldset>
            </main>
            <aside
              className={`posting-editor-panel posting-panel-${panel} ${panel ? "" : "posting-hidden"}`}
            >
              <button
                className="posting-panel-back"
                aria-label="Закрыть панель"
                onClick={() => {
                  setPanel("");
                  setMobilePanel(false);
                }}
              >
                <ChevronLeft size={22} />
              </button>
              <fieldset aria-busy={busy}>
                {panel === "preview" && (
                  <>
                    <h3 className="mb-4 text-lg font-semibold">Предпросмотр</h3>
                    {chosen.length > 0 && (
                      <div className="posting-preview-selectors">
                        <div>
                          {[...new Set(chosen.map((c) => c.kind))].map(
                            (kind) => (
                              <button
                                key={kind}
                                aria-label={`Предпросмотр ${kind}`}
                                aria-pressed={activePreview?.kind === kind}
                                onClick={() =>
                                  setPreviewChannel(
                                    chosen.find((c) => c.kind === kind)!.id,
                                  )
                                }
                              >
                                <PostingSocialIcon kind={kind} size={26} />
                              </button>
                            ),
                          )}
                        </div>
                        <div>
                          {chosen
                            .filter((c) => c.kind === activePreview?.kind)
                            .map((c) => (
                              <button
                                key={c.id}
                                aria-label={`Предпросмотр: ${c.title}`}
                                aria-pressed={activePreview?.id === c.id}
                                onClick={() => setPreviewChannel(c.id)}
                              >
                                {c.avatar ? (
                                  <img
                                    src={`/api/assets/${c.avatar}`}
                                    alt={c.title}
                                  />
                                ) : (
                                  <PostingSocialIcon kind={c.kind} size={38} />
                                )}
                              </button>
                            ))}
                        </div>
                      </div>
                    )}
                    <div className="space-y-4">
                      {(chosen.length
                        ? [activePreview!]
                        : [{ id: "preview", title: "Ваш канал", kind: "post" }]
                      ).map((c) => (
                        <article key={c.id} className="posting-preview-card">
                          <div className="posting-preview-author">
                            {"avatar" in c && c.avatar ? (
                              <img
                                className="posting-preview-avatar"
                                src={`/api/assets/${c.avatar}`}
                                alt=""
                              />
                            ) : (
                              <PostingSocialIcon kind={c.kind} />
                            )}
                            <div>
                              {c.title}
                              <span className="ml-2 text-xs text-ink3">
                                {c.kind}
                              </span>
                              <small>
                                {date || new Date().toLocaleDateString("ru-RU")}{" "}
                                {time}
                              </small>
                            </div>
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
                            draft.videoMime,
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
                            <div
                              className={`grid ${media.length > 1 ? "grid-cols-2" : "grid-cols-1"} gap-1`}
                            >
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
                          <div className="posting-preview-reactions">
                            <Heart size={20} />
                            <MessageSquare size={20} />
                            <Forward size={20} />
                            <span className="posting-preview-views">
                              <Eye size={14} />∞
                            </span>
                          </div>
                        </article>
                      ))}
                    </div>
                  </>
                )}
                {panel === "drafts" && (
                  <div className="posting-drafts-panel">
                    <h3>Черновики</h3>
                    <button
                      className="posting-outline"
                      onClick={() => setDraftOldest(!draftOldest)}
                    >
                      <ArrowUpWideNarrow size={20} />
                      {draftOldest ? "Сначала старые" : "Сначала новые"}
                    </button>
                    <div className="posting-draft-grid">
                      {[...draftRows]
                        .sort(
                          (a, b) =>
                            (draftOldest ? 1 : -1) *
                            (Date.parse(a.created) - Date.parse(b.created)),
                        )
                        .map((r) => (
                          <a
                            key={r.id}
                            href={`/app/crossposting?edit=${r.id}`}
                            onClick={(e) => {
                              e.preventDefault();
                              void work(async () => {
                                if (dirty) await save();
                                router.push(`/app/crossposting?edit=${r.id}`);
                                router.refresh();
                              });
                            }}
                          >
                            <span className="posting-draft-tag">
                              Черновик <ImagePlus size={17} />
                            </span>
                            <p>{r.body || r.topic}</p>
                            {(r.media[0] || r.image_id) && (
                              <img
                                src={`/api/assets/${r.media[0] || r.image_id}`}
                                alt="Изображение черновика"
                              />
                            )}
                            <footer>
                              {r.targets?.map((t) => (
                                <span key={t.channel}>
                                  <PostingSocialIcon kind={t.kind} size={23} />
                                  {t.channel}
                                </span>
                              ))}
                              <span>☆</span>
                            </footer>
                          </a>
                        ))}
                    </div>
                    {!draftRows.length && (
                      <p className="posting-panel-empty">
                        Пока нет сохранённых черновиков
                      </p>
                    )}
                  </div>
                )}
                {panel === "ai" && !aiTool && (
                  <CrosspostingAiCatalog
                    previewOnly={previewOnly}
                    previewCards={previewCards}
                    onSelect={(mode) => {
                      if (mode === "chat") {
                        choosePanel("chat");
                        return;
                      }
                      setAiMode(mode);
                      if (["rewrite", "correct", "draft"].includes(mode))
                        setAiPrompt(text);
                      setAiTool(true);
                    }}
                    onCard={(card) => {
                      if (card.id.startsWith("assistant:")) {
                        setAiMode(card.prompt);
                        setAiTool(true);
                      } else {
                        setAiPrompt(card.prompt);
                        setResults(card.text ? [card.text] : []);
                        setAiTool(true);
                      }
                    }}
                  />
                )}
                {panel === "ai" && aiTool && (
                  <>
                    <button
                      className="posting-header-link"
                      onClick={() => setAiTool(false)}
                    >
                      <ChevronLeft size={18} />
                      Ассистенты
                    </button>
                    <h3 className="mb-4 text-lg font-semibold">
                      Написать пост
                    </h3>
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
                          ["rewrite", "Переписать текст"],
                          ["correct", "Исправить ошибки"],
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
                            setText(r.text);
                            setMessage("Текст добавлен в публикацию");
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
                          <button
                            className="pill"
                            onClick={() =>
                              void work(async () => {
                                const prefs = await crosspostingPreferences();
                                await crosspostingPreferences({
                                  ...prefs,
                                  cards: [
                                    ...prefs.cards,
                                    {
                                      id: crypto.randomUUID(),
                                      name:
                                        aiPrompt.slice(0, 100) ||
                                        "Написать пост",
                                      prompt: aiPrompt,
                                      text: r,
                                      created: new Date().toISOString(),
                                    },
                                  ],
                                });
                                setMessage("Карточка сохранена");
                              })
                            }
                          >
                            Сохранить
                          </button>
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
                  <>
                    <h3>Настройки поста</h3>
                    <section className="posting-general-settings">
                      <h4>Общие настройки</h4>
                      <label className="posting-notification-setting">
                        <input
                          type="checkbox"
                          role="switch"
                          checked={draft.settings?.notifyPublished !== false}
                          onChange={(e) =>
                            change({
                              settings: {
                                ...cleanCrossSettings(draft.settings),
                                notifyPublished: e.target.checked,
                              },
                            })
                          }
                        />
                        <span className="posting-toggle" />
                        Уведомлять о выходе поста
                      </label>
                    </section>
                  </>
                )}
                {panel === "parameters" && (
                  <div className="posting-parameters space-y-4">
                    <h3>Параметры публикации</h3>{" "}
                    <div className="posting-history">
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
                        <Undo2 size={16} />
                        <span className="sr-only">Отменить</span>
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
                        <Redo2 size={16} />
                        <span className="sr-only">Повторить</span>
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
                        <Eraser size={16} />
                        <span className="sr-only">Очистить</span>
                      </button>
                    </div>
                    <label className="label">
                      Версия текста
                      <select
                        className="input"
                        value={variant}
                        onChange={(e) => setVariant(e.target.value)}
                      >
                        <option value="all">Общий текст</option>
                        {[...new Set(chosen.map((c) => c.kind))].map((k) => (
                          <option key={k} value={k}>
                            {k}
                          </option>
                        ))}
                      </select>
                    </label>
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
                    <CrosspostingSettings
                      value={draft.settings}
                      onChange={(settings) => change({ settings })}
                    />
                  </div>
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
                    <h3 className="text-lg font-semibold">
                      Подключить аккаунт/паблик
                    </h3>{" "}
                    <CrosspostingConnect
                      previewOnly={previewOnly}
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
                      <label key={c.id} className="posting-select-channel">
                        <PostingSocialIcon kind={c.kind} />
                        <span>{c.title}</span>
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
                      </label>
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
              {panel !== "ai" && (
                <button
                  className="posting-panel-bottom-close"
                  onClick={() => {
                    setPanel("");
                    setMobilePanel(false);
                  }}
                >
                  Закрыть
                </button>
              )}
            </aside>
          </div>
          <footer className="posting-editor-footer">
            <p role="status" className="posting-save-status">
              {message || (dirty ? "Есть несохранённые изменения" : "")}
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
              Сохранить как черновик
            </button>
            <button
              disabled={
                busy ||
                (!draft.body.trim() &&
                  !media.length &&
                  !draft.videoId &&
                  !draft.settings?.poll) ||
                !chosen.length
              }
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
              disabled={
                busy ||
                (!draft.body.trim() &&
                  !media.length &&
                  !draft.videoId &&
                  !draft.settings?.poll) ||
                !chosen.length
              }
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
