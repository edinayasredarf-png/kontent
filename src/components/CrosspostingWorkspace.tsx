"use client";
import { useState, type ComponentProps } from "react";
import { CrosspostingForm } from "./CrosspostingForm";
import { CrosspostingBoard } from "./CrosspostingBoard";
import type { CrossRow } from "@/lib/crossposting/list";
export function CrosspostingWorkspace({
  rows,
  ...props
}: ComponentProps<typeof CrosspostingForm> & { rows: CrossRow[] }) {
  const [open, setOpen] = useState(!!props.initial),
    [request, setRequest] = useState<{ panel: string; serial: number }>();
  const show = (panel = "") => setRequest({ panel, serial: Date.now() });
  return (
    <div className={`posting-workspace ${open ? "posting-is-editing" : ""}`}>
      <div hidden={open}>
        <CrosspostingBoard
          rows={rows}
          factories={props.factories}
          onCreate={() => show()}
          onDrafts={() => show("drafts")}
        />
      </div>
      <CrosspostingForm
        {...props}
        drafts={rows.filter((r) => r.draft)}
        openRequest={request}
        onOpenChange={setOpen}
      />
    </div>
  );
}
