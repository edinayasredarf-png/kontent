"use client";
import { useEffect, useState } from "react";
import {
  crosspostingLibrary,
  searchCrossStock,
  pickCrossStock,
} from "@/lib/crossposting-actions";
export function CrosspostingLibrary({
  factory,
  onAdd,
  save,
}: {
  factory: string;
  onAdd: (id: string) => void;
  save: () => Promise<string>;
}) {
  const [photos, setPhotos] = useState<{ id: string; name: string }[]>([]),
    [query, setQuery] = useState(""),
    [stock, setStock] = useState<
      { id: string; thumb: string; author: string; credit: string }[]
    >([]),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  useEffect(() => {
    crosspostingLibrary(factory)
      .then(setPhotos)
      .catch(() => setMessage("Библиотека недоступна"));
  }, [factory]);
  return (
    <div className="space-y-4">
      <h3 className="text-lg font-semibold">Библиотека бренда</h3>
      <div className="grid grid-cols-3 gap-2">
        {photos.map((p) => (
          <button key={p.id} title={p.name} onClick={() => onAdd(p.id)}>
            <img
              alt={p.name}
              src={`/api/assets/${p.id}`}
              className="h-24 w-full rounded-xl object-cover"
            />
          </button>
        ))}
      </div>
      {!photos.length && (
        <p className="text-sm text-ink2">У бренда пока нет изображений.</p>
      )}
      <h3 className="font-semibold">Unsplash</h3>
      <input
        className="input"
        placeholder="Поиск фотографий"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <button
        className="btn btn-ghost"
        disabled={busy || !query.trim()}
        onClick={async () => {
          setBusy(true);
          try {
            const r = await searchCrossStock(query);
            if (!r.ok) throw Error(r.error);
            setStock(r.photos);
          } catch (e) {
            setMessage((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        Найти фотографии
      </button>
      <div className="grid grid-cols-2 gap-3">
        {stock.map((p) => (
          <div key={p.id}>
            <button
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const id = await save(),
                    r = await pickCrossStock(id, p.id);
                  onAdd(r.id);
                } catch (e) {
                  setMessage((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <img
                src={p.thumb}
                alt={`Фото: ${p.author}`}
                className="h-28 w-full rounded-xl object-cover"
              />
            </button>
            <a
              className="text-xs underline"
              target="_blank"
              rel="noreferrer"
              href={p.credit}
            >
              {p.author} / Unsplash
            </a>
          </div>
        ))}
      </div>
      <p role="status" className="text-xs text-ink2">
        {message}
      </p>
    </div>
  );
}
