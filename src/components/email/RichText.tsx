"use client";
import {useEffect,useRef} from "react";
import {safeRich} from "@/lib/email/design";
export function RichText({value,onChange,disabled}:{value:string;onChange:(v:string)=>void;disabled:boolean}){
 const ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{if(ref.current&&document.activeElement!==ref.current)ref.current.innerHTML=safeRich(value);},[value]);
 const exec=(cmd:string,arg?:string)=>{ref.current?.focus();document.execCommand(cmd,false,arg);if(ref.current)onChange(ref.current.innerHTML);};
 return <div className="rounded-xl border border-line"><div className="flex flex-wrap gap-1 border-b border-line p-1">{[["bold","Ж"],["italic","К"],["underline","Ч"],["insertUnorderedList","• Список"],["insertOrderedList","1. Список"]].map(([cmd,label])=><button type="button" key={cmd} className="rounded p-2 text-xs hover:bg-tile" disabled={disabled} onMouseDown={e=>e.preventDefault()} onClick={()=>exec(cmd)}>{label}</button>)}<button type="button" className="rounded p-2 text-xs" disabled={disabled} onMouseDown={e=>e.preventDefault()} onClick={()=>{const url=prompt("Ссылка (https://…)");if(url&&/^https?:\/\//i.test(url))exec("createLink",url);}}>Ссылка</button></div><div ref={ref} role="textbox" aria-label="Текст блока" aria-multiline contentEditable={!disabled} suppressContentEditableWarning className="min-h-40 p-3 text-sm outline-none [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-5 [&_ol]:pl-5" onBlur={()=>{if(ref.current)onChange(safeRich(ref.current.innerHTML));}} onPaste={e=>{e.preventDefault();exec("insertText",e.clipboardData.getData("text/plain"));}}/></div>;
}
