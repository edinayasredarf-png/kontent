"use client";
import { useState } from "react";
import { Loader2, Sparkles, Undo2 } from "lucide-react";
import { aiEditTextAction } from "@/lib/text-actions";

const OPS: [string, string][] = [["shorten", "Сократить"], ["expand", "Увеличить"], ["fix", "Исправить ошибки"], ["polish", "Улучшить"], ["simple", "Проще"], ["hook", "Цепляющее начало"], ["formal", "Деловой тон"], ["friendly", "Дружелюбный тон"]];

/**
 * Панель ИИ-правки текста: быстрые команды и своя инструкция. Работает с любым полем через getText/setText.
 * Результат сразу попадает в поле, предыдущий вариант хранится: кнопка «Вернуть» возвращает его.
 */
export function AiTextTools({ getText, setText, price, itemId, factoryId,context }: { getText: () => string; setText: (t: string) => void; price: string; itemId?:string;factoryId?:string;context?:string }) {
  const [busy, setBusy] = useState("");
  const [custom, setCustom] = useState("");
  const [prev, setPrev] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const run = async (op: string, instruction?: string) => {
    const before = getText();
    setBusy(op); setMsg(null);
    const r = await aiEditTextAction(before, op, instruction,itemId,factoryId,context).catch(() => null);
    setBusy("");
    if (r?.ok && r.text.trim()===before.trim()) { setMsg({ok:true,text:"Правка не потребовалась: текст уже соответствует команде."}); }
    else if (r?.ok) { setPrev(before); setText(r.text); if (op === "custom") setCustom(""); setMsg({ ok: true, text: "Текст изменён. Сохраните материал, чтобы сохранить результат." }); }
    else setMsg({ ok: false, text: r && !r.ok ? r.error : "Не удалось выполнить" });
  };
  return (
    <div className="space-y-2 rounded-2xl bg-tile p-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="flex items-center gap-1 pr-1 text-xs font-semibold text-ink2"><Sparkles size={13} />Доработать ИИ{price ? <span className="font-normal text-ink3"> · {price}</span> : null}</span>
        {OPS.map(([k, l]) => (
          <button key={k} type="button" disabled={!!busy} onClick={() => run(k)} className="chip chip-toggle cursor-pointer !px-2.5 !py-1 text-xs">{busy === k && <Loader2 size={12} className="mr-1 animate-spin" />}{l}</button>
        ))}
        {prev !== null && <button type="button" onClick={() => { setText(prev); setPrev(null); setMsg(null); }} className="chip cursor-pointer !px-2.5 !py-1 text-xs"><Undo2 size={12} className="mr-1" />Вернуть</button>}
      </div>
      <div className="flex gap-2">
        <input value={custom} onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (!busy && custom.trim().length >= 3) void run("custom", custom); } }} maxLength={400}
          placeholder="Своя команда: например «сделай короче для Telegram» или «добавь призыв записаться»" className="input !bg-surface !py-1.5 text-xs" />
        <button type="button" disabled={!!busy || custom.trim().length < 3} onClick={() => run("custom", custom)} className="btn btn-ghost !py-1.5 text-xs">{busy === "custom" && <Loader2 size={13} className="animate-spin" />}Выполнить</button>
      </div>
      {prev!==null&&<details className="rounded-xl bg-surface p-3 text-xs"><summary className="cursor-pointer font-medium">Сравнить текст до и после правки</summary><div className="mt-3 grid gap-3 sm:grid-cols-2"><div><b>Было</b><pre className="mt-2 whitespace-pre-wrap font-sans leading-relaxed">{prev}</pre></div><div><b>Стало</b><pre className="mt-2 whitespace-pre-wrap font-sans leading-relaxed">{getText()}</pre></div></div></details>}
      <p className="text-[11px] text-ink3">{itemId||factoryId?"Учитываются стиль бренда, настройки завода и сохранённые источники. Проверка и до одного автоисправления включены в цену.":"Без привязки к материалу применяется только ваша команда; источники бренда не выбраны."}</p>
      {msg && <p className={`text-xs ${msg.ok ? "text-good" : "text-bad"}`}>{msg.text}</p>}
    </div>
  );
}
