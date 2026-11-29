/* eslint-disable @next/next/no-img-element */
"use client";

import { AlertCircle, Check, CheckCheck, RotateCw } from "lucide-react";
import type { SupportMessage } from "@/lib/support/supportChat";
import { SupportVoicePlayer } from "./SupportVoicePlayer";

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const firstName = (n?: string | null) => (n ?? "").trim().split(/\s+/)[0] || "Support";

type Props = {
  message: SupportMessage;
  showName: boolean;
  seen: boolean;
  onOpenImage: (url: string) => void;
  onRetry: (m: SupportMessage) => void;
};

/** One chat message, WhatsApp style. Driver's own messages on the right in blue; support on the left. */
export const SupportBubble = ({ message: m, showName, seen, onOpenImage, onRetry }: Props) => {
  if (m.senderType === "SYSTEM") {
    return (
      <div className="my-2 flex justify-center px-6">
        <span className="rounded-2xl bg-surface px-3.5 py-2 text-center text-[13px] leading-snug text-text-2 shadow-[0_0_0_0.5px_var(--separator)]">
          {m.body}
        </span>
      </div>
    );
  }

  const mine = m.senderType === "DRIVER";
  const url = m.localUrl || m.attachmentUrl || undefined;
  const media = m.kind === "IMAGE" || m.kind === "VIDEO";

  return (
    <div className={`flex ${mine ? "justify-end" : "justify-start"} ${showName ? "mt-3" : "mt-1"}`}>
      <div className={`flex max-w-[82%] flex-col ${mine ? "items-end" : "items-start"}`}>
        {showName && !mine && (
          <span className="mb-1 ml-3 flex items-center gap-1.5 text-[12px] font-semibold text-text-3">
            {firstName(m.senderName)}
            <span className="rounded-full bg-accent-soft px-1.5 py-px text-[10px] font-bold text-accent">SUPPORT</span>
          </span>
        )}
        <div
          className={`relative overflow-hidden ${media ? "p-1" : "px-3.5 py-2"} rounded-[20px] ${
            mine ? "rounded-br-md bg-accent text-white" : "rounded-bl-md bg-surface text-text shadow-[0_0_0_0.5px_var(--separator)]"
          } ${m.pending === "failed" ? "opacity-70" : ""}`}
        >
          {m.kind === "IMAGE" && url && (
            <button type="button" className="relative block" onClick={() => onOpenImage(url)} aria-label="Open photo">
              <img src={url} alt="" className="block max-h-[300px] w-[240px] max-w-full rounded-[16px] bg-fill object-cover" loading="lazy" />
              {m.pending === "sending" && <Progress value={m.progress} />}
            </button>
          )}
          {m.kind === "VIDEO" && url && (
            <div className="relative">
              <video src={url} controls playsInline preload="metadata" className="block max-h-[320px] w-[240px] max-w-full rounded-[16px] bg-black" />
              {m.pending === "sending" && <Progress value={m.progress} />}
            </div>
          )}
          {m.kind === "AUDIO" && url && (
            <div className="relative">
              <SupportVoicePlayer src={url} duration={m.durationSeconds} mine={mine} />
              {m.pending === "sending" && (
                <span className="mt-1 block text-[11px] opacity-80">Sending… {Math.round(m.progress ?? 0)}%</span>
              )}
            </div>
          )}
          {m.body && <p className={`whitespace-pre-wrap break-words text-[16px] leading-[1.4] ${media ? "px-2.5 pb-1 pt-1.5" : ""}`}>{m.body}</p>}
          <span className={`flex items-center justify-end gap-1 text-[11px] ${media ? "px-2 pb-0.5" : ""} ${mine ? "text-white/80" : "text-text-4"}`}>
            {time(m.createdAt)}
            {mine && !m.pending && (seen ? <CheckCheck size={15} className="text-[#a8e6ff]" aria-label="Seen" /> : <Check size={15} aria-label="Sent" />)}
            {mine && m.pending === "sending" && !media && m.kind !== "AUDIO" && (
              <span className="inline-block h-2.5 w-2.5 animate-spin rounded-full border-[1.5px] border-white border-t-transparent" aria-label="Sending" />
            )}
          </span>
        </div>
        {m.pending === "failed" && (
          <button
            type="button"
            onClick={() => onRetry(m)}
            className="pressable mt-1.5 flex items-center gap-1.5 rounded-full bg-danger-soft px-3 py-1.5 text-[13px] font-semibold text-danger"
          >
            <AlertCircle size={15} /> Not sent. <RotateCw size={14} /> Tap to try again
          </button>
        )}
      </div>
    </div>
  );
};

const Progress = ({ value }: { value?: number }) => {
  const v = Math.max(4, Math.min(100, value ?? 0));
  return (
    <span className="absolute inset-0 flex items-center justify-center rounded-[16px] bg-black/35">
      <svg viewBox="0 0 36 36" className="h-12 w-12 -rotate-90">
        <circle cx="18" cy="18" r="15" fill="none" stroke="rgba(255,255,255,.3)" strokeWidth="3" />
        <circle cx="18" cy="18" r="15" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${(v / 100) * 94.2} 94.2`} />
      </svg>
    </span>
  );
};
