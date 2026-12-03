/* eslint-disable @next/next/no-img-element */
"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  Camera,
  Car,
  ChevronLeft,
  ClipboardCheck,
  Image as ImageIcon,
  KeyRound,
  Mic,
  SendHorizontal,
  Smartphone,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Video,
  Wallet,
  X,
  HelpCircle,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCurrentUser } from "@/lib/api/hooks/useUsers";
import {
  SUPPORT_CONVERSATION_QUERY_KEY,
  newClientId,
  patchSupportMessage,
  supportApi,
  upsertSupportMessage,
  useMarkSupportRead,
  useSupportConversation,
  useSupportTyping,
  type SupportConversation,
  type SupportMessage,
  type SupportMessageKind,
  type SupportTopic,
} from "@/lib/support/supportChat";
import { SUPPORT_UPLOAD_FAILED, prepareSupportFile, uploadSupportFile } from "@/lib/support/supportUpload";
import { useVoiceRecorder } from "@/lib/support/useVoiceRecorder";
import { requestErrorReport, screenLabel, useAppErrors } from "@/lib/support/appErrors";
import { Sheet } from "@/components/ui/Dialog";
import { useToast } from "@/providers/ToastProvider";
import { SupportBubble } from "./SupportBubble";

const TOPICS: { topic: SupportTopic; label: string; text: string; icon: typeof Car; tint: string }[] = [
  { topic: "TRIP", label: "My trip", text: "I need help with my trip.", icon: Car, tint: "bg-[#e8f1ff] text-[#0673ff]" },
  { topic: "PILOT_REPORT", label: "Pilot report", text: "I need help with my pilot report (checklist).", icon: ClipboardCheck, tint: "bg-[#e7f8ef] text-[#12b76a]" },
  { topic: "PAYMENT", label: "Payment", text: "I need help with my payment.", icon: Wallet, tint: "bg-[#fff6ed] text-[#b54708]" },
  { topic: "LOGIN", label: "Login / password", text: "I can't log in to the app.", icon: KeyRound, tint: "bg-[#f4ebff] text-[#7a5af8]" },
  { topic: "VEHICLE", label: "Car needs repair", text: "There is a problem with the car.", icon: Car, tint: "bg-[#fef3f2] text-[#d92d20]" },
  { topic: "APP", label: "App problem", text: "The app is not working well.", icon: Smartphone, tint: "bg-[#f2f4f7] text-[#475367]" },
];

const MAX_VIDEO_MB = 60;
const firstName = (n?: string | null) => (n ?? "").trim().split(/\s+/)[0] || "";
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(new Date()) - start(d)) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "short" });
};

/** Keeps the chat above the on-screen keyboard (iOS doesn't shrink the page for it). */
const useViewportHeight = () => {
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => setHeight(vv.height);
    update();
    vv.addEventListener("resize", update);
    return () => vv.removeEventListener("resize", update);
  }, []);
  return height;
};

/**
 * The driver's help chat. Built for drivers who don't read or type much: big buttons, quick topics to start,
 * voice notes with one tap, photos and videos from the camera, and the names of the people helping.
 */
export const SupportChatScreen = () => {
  const router = useRouter();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { data: me } = useCurrentUser();
  const myFirstName = me?.data.firstName;
  const conversation = useSupportConversation();
  const data = conversation.data;
  const messages = useMemo(() => data?.messages ?? [], [data?.messages]);
  const current = data?.currentCase ?? null;
  const typing = useSupportTyping();
  const voice = useVoiceRecorder();
  const viewportHeight = useViewportHeight();

  const [text, setText] = useState("");
  const [topic, setTopic] = useState<SupportTopic | undefined>();
  const [attachOpen, setAttachOpen] = useState(false);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [rating, setRating] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const held = useRef(new Map<string, { file: File; kind: SupportMessageKind; seconds?: number }>());
  const lastTyping = useRef(0);

  // An app error the driver hasn't sent yet (last 30 minutes): offer it right above the message box.
  const appErrors = useAppErrors();
  const unsentError = useMemo(() => appErrors.find((e) => !e.reported && Date.now() - e.at < 30 * 60_000), [appErrors]);

  const lastStaffId = useMemo(() => [...messages].reverse().find((m) => m.senderType === "STAFF")?.id, [messages]);
  useMarkSupportRead(true, lastStaffId);

  useEffect(() => {
    if (voice.error) toast.error(voice.error);
  }, [voice.error, toast]);

  // ------------------------------------------------------------ scrolling
  const toBottom = useCallback((smooth = false) => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  }, []);
  useLayoutEffect(() => {
    if (atBottom) toBottom();
  }, [messages.length, typing, viewportHeight]); // eslint-disable-line react-hooks/exhaustive-deps

  const onScroll = async () => {
    const el = scrollRef.current;
    if (!el) return;
    setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 90);
    if (el.scrollTop < 80 && data?.hasMore && !loadingOlder) {
      setLoadingOlder(true);
      const before = data.messages.find((m) => !m.pending)?.createdAt;
      const prevHeight = el.scrollHeight;
      try {
        const older = await supportApi.conversation(before);
        queryClient.setQueryData<SupportConversation>(SUPPORT_CONVERSATION_QUERY_KEY, (d) =>
          d ? { ...d, messages: [...older.messages.filter((o) => !d.messages.some((m) => m.id === o.id)), ...d.messages], hasMore: older.hasMore } : d,
        );
        requestAnimationFrame(() => {
          if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight - prevHeight;
        });
      } catch {
        // Try again on the next scroll.
      } finally {
        setLoadingOlder(false);
      }
    }
  };

  // ------------------------------------------------------------ sending
  const ensureConversation = () => {
    if (!queryClient.getQueryData(SUPPORT_CONVERSATION_QUERY_KEY)) {
      queryClient.setQueryData<SupportConversation>(SUPPORT_CONVERSATION_QUERY_KEY, {
        currentCase: null,
        messages: [],
        hasMore: false,
        unreadCount: 0,
      });
    }
  };

  const optimistic = (clientId: string, partial: Partial<SupportMessage>): SupportMessage => ({
    id: `local-${clientId}`,
    caseId: current?.id ?? "",
    clientId,
    senderType: "DRIVER",
    kind: "TEXT",
    createdAt: new Date().toISOString(),
    pending: "sending",
    ...partial,
  });

  const deliver = async (clientId: string, body: Parameters<typeof supportApi.send>[0]) => {
    try {
      const saved = await supportApi.send(body);
      upsertSupportMessage(queryClient, saved);
      held.current.delete(clientId);
      // A new case brings its welcome message and the case itself over the socket; refetch in case it's down.
      if (!current || current.status === "CLOSED") void queryClient.invalidateQueries({ queryKey: SUPPORT_CONVERSATION_QUERY_KEY });
    } catch {
      patchSupportMessage(queryClient, clientId, { pending: "failed" });
    }
  };

  const sendText = (value: string, withTopic?: SupportTopic, clientId = newClientId()) => {
    const body = value.trim();
    if (!body) return;
    ensureConversation();
    upsertSupportMessage(queryClient, optimistic(clientId, { body }));
    setAtBottom(true);
    void deliver(clientId, { clientId, kind: "TEXT", body, topic: withTopic ?? topic });
  };

  const sendFile = async (raw: File, kind: SupportMessageKind, seconds?: number, clientId = newClientId(), retry = false) => {
    ensureConversation();
    const caption = kind === "AUDIO" || retry ? "" : text.trim();
    if (caption) setText("");
    const file = kind === "IMAGE" ? await prepareSupportFile(raw) : raw;
    held.current.set(clientId, { file, kind, seconds });
    if (!retry) {
      upsertSupportMessage(
        queryClient,
        optimistic(clientId, { kind, body: caption || null, localUrl: URL.createObjectURL(file), durationSeconds: seconds, progress: 0, attachmentMime: file.type }),
      );
    }
    setAtBottom(true);
    try {
      const url = await uploadSupportFile(file, (p) => patchSupportMessage(queryClient, clientId, { progress: p }));
      await deliver(clientId, {
        clientId,
        kind,
        body: caption || undefined,
        attachmentUrl: url,
        attachmentMime: file.type,
        attachmentSize: file.size,
        durationSeconds: seconds,
        topic,
      });
    } catch {
      patchSupportMessage(queryClient, clientId, { pending: "failed" });
      toast.error(SUPPORT_UPLOAD_FAILED);
    }
  };

  const retry = (m: SupportMessage) => {
    if (!m.clientId) return;
    patchSupportMessage(queryClient, m.clientId, { pending: "sending" });
    const h = held.current.get(m.clientId);
    if (m.kind === "TEXT") void deliver(m.clientId, { clientId: m.clientId, kind: "TEXT", body: m.body ?? "" });
    else if (h) void sendFile(h.file, h.kind, h.seconds, m.clientId, true);
  };

  const onPicked = (files: FileList | null, input: HTMLInputElement | null) => {
    setAttachOpen(false);
    const file = files?.[0];
    if (input) input.value = "";
    if (!file) return;
    if (file.type.startsWith("video/")) {
      if (file.size > MAX_VIDEO_MB * 1024 * 1024) {
        toast.error("This video is too long. Please send a shorter video (under 1 minute).");
        return;
      }
      void sendFile(file, "VIDEO");
    } else if (file.type.startsWith("image/")) {
      void sendFile(file, "IMAGE");
    } else {
      toast.error("Please send a photo or a video.");
    }
  };

  const onType = (value: string) => {
    setText(value);
    const now = Date.now();
    if (value.trim() && current?.status === "OPEN" && now - lastTyping.current > 3500) {
      lastTyping.current = now;
      void supportApi.typing().catch(() => undefined);
    }
  };

  const finishVoice = async () => {
    const note = await voice.stop();
    if (note) void sendFile(note.file, "AUDIO", note.seconds);
  };

  const rate = async (value: "HELPFUL" | "NOT_HELPFUL") => {
    if (!current) return;
    setRating(true);
    try {
      const view = await supportApi.rate(current.id, value);
      queryClient.setQueryData<SupportConversation>(SUPPORT_CONVERSATION_QUERY_KEY, (d) => (d ? { ...d, currentCase: view } : d));
      toast.success(value === "HELPFUL" ? "Thank you!" : "Sorry about that. Send a message and we will help again.");
    } catch {
      toast.error("Couldn't send. Please try again.");
    } finally {
      setRating(false);
    }
  };

  // ------------------------------------------------------------ render
  const helpers = current?.status === "OPEN" ? current.participants : [];
  const staffRead = data?.staffLastReadAt ? new Date(data.staffLastReadAt).getTime() : 0;
  const empty = !conversation.isLoading && messages.length === 0;
  const subtitle = typing
    ? `${firstName(typing.name)} is typing…`
    : helpers.length
      ? `${helpers.map((p) => firstName(p.name)).join(" & ")} ${helpers.length > 1 ? "are" : "is"} helping you`
      : "We usually reply in a few minutes";

  return (
    <div
      className="fixed inset-x-0 flex flex-col bg-bg"
      style={{
        // Below the support access banner, when an admin is in the account.
        top: "var(--support-banner-h, 0px)",
        height: `calc(${viewportHeight ? `${viewportHeight}px` : "100dvh"} - var(--support-banner-h, 0px))`,
      }}
    >
      {/* Header */}
      <header className="glass safe-top z-10 flex items-center gap-2 border-b px-2 pb-2 pt-2">
        <button type="button" onClick={() => (window.history.length > 1 ? router.back() : router.replace("/home"))} className="pressable flex h-11 w-11 items-center justify-center rounded-full text-accent" aria-label="Back">
          <ChevronLeft size={28} />
        </button>
        <span className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent">
          <img src="/icons/icon-192.png" alt="" className="h-full w-full object-cover" />
          <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-success ring-2 ring-bg" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[17px] font-semibold leading-tight">Muvment Support</div>
          <div className={`truncate text-[13px] ${typing ? "font-medium text-success" : "text-text-3"}`}>{subtitle}</div>
        </div>
      </header>

      {/* Messages */}
      <div ref={scrollRef} onScroll={onScroll} className="scroll-y flex-1 overflow-y-auto px-3 pb-3 pt-2">
        {loadingOlder && (
          <div className="flex justify-center py-2">
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-fill-strong border-t-accent" />
          </div>
        )}
        {conversation.isLoading && (
          <div className="flex h-full items-center justify-center">
            <span className="h-7 w-7 animate-spin rounded-full border-[3px] border-fill-strong border-t-accent" />
          </div>
        )}

        {empty && (
          <div className="anim-rise-in mx-auto flex max-w-md flex-col items-center px-2 pb-4 pt-6 text-center">
            <span className="flex h-20 w-20 items-center justify-center rounded-full bg-accent-soft text-accent">
              <HelpCircle size={42} />
            </span>
            <h1 className="mt-4 text-[24px] font-bold leading-tight">Hi{myFirstName ? ` ${myFirstName}` : ""} 👋</h1>
            <p className="mt-1.5 text-[17px] leading-snug text-text-2">What do you need help with? Tap one, or send a voice message.</p>
            <div className="mt-5 grid w-full grid-cols-2 gap-2.5">
              {TOPICS.map((t) => (
                <button
                  key={t.topic}
                  type="button"
                  onClick={() => {
                    // A car that needs fixing is a maintenance request, not a chat.
                    if (t.topic === "VEHICLE") {
                      router.push("/maintenance/new");
                      return;
                    }
                    setTopic(t.topic);
                    sendText(t.text, t.topic);
                    requestAnimationFrame(() => inputRef.current?.focus());
                  }}
                  className="pressable flex flex-col items-start gap-2 rounded-[20px] bg-surface p-3.5 text-left shadow-[0_0_0_0.5px_var(--separator)]"
                >
                  <span className={`flex h-11 w-11 items-center justify-center rounded-2xl ${t.tint}`}>
                    <t.icon size={24} />
                  </span>
                  <span className="text-[16px] font-semibold leading-tight">{t.label}</span>
                </button>
              ))}
            </div>
            <p className="mt-5 flex items-center gap-2 text-[14px] text-text-3">
              <Mic size={16} /> Tap the blue mic below to talk to us
            </p>
          </div>
        )}

        {messages.map((m, i) => {
          const prev = messages[i - 1];
          const newDay = !prev || new Date(prev.createdAt).toDateString() !== new Date(m.createdAt).toDateString();
          const showName = !prev || newDay || prev.senderType !== m.senderType || prev.senderUserId !== m.senderUserId;
          return (
            <Fragment key={m.clientId || m.id}>
              {newDay && (
                <div className="my-3 flex justify-center">
                  <span className="rounded-full bg-fill px-3 py-1 text-[12px] font-semibold text-text-2">{dayLabel(m.createdAt)}</span>
                </div>
              )}
              <SupportBubble
                message={m}
                showName={showName}
                seen={m.senderType === "DRIVER" && !m.pending && new Date(m.createdAt).getTime() <= staffRead}
                onOpenImage={setLightbox}
                onRetry={retry}
              />
            </Fragment>
          );
        })}

        {typing && (
          <div className="mt-2 flex justify-start">
            <div className="flex items-center gap-1 rounded-[20px] rounded-bl-md bg-surface px-4 py-3.5 shadow-[0_0_0_0.5px_var(--separator)]" aria-label="Support is typing">
              {[0, 1, 2].map((d) => (
                <span key={d} className="h-2 w-2 animate-bounce rounded-full bg-text-4" style={{ animationDelay: `${d * 0.15}s` }} />
              ))}
            </div>
          </div>
        )}

        {current?.status === "CLOSED" && messages.length > 0 && (
          <div className="mx-auto mt-4 max-w-sm rounded-[22px] bg-surface p-4 text-center shadow-[0_0_0_0.5px_var(--separator)]">
            {current.rating ? (
              <p className="text-[16px] font-semibold">
                {current.rating === "HELPFUL" ? "👍 Thanks for telling us!" : "👎 Sorry. Send a message and we will help again."}
              </p>
            ) : (
              <>
                <p className="text-[17px] font-semibold">Did we solve your problem?</p>
                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <button type="button" disabled={rating} onClick={() => void rate("HELPFUL")} className="pressable flex h-14 items-center justify-center gap-2 rounded-2xl bg-success-soft text-[17px] font-semibold text-success-text">
                    <ThumbsUp size={22} /> Yes
                  </button>
                  <button type="button" disabled={rating} onClick={() => void rate("NOT_HELPFUL")} className="pressable flex h-14 items-center justify-center gap-2 rounded-2xl bg-danger-soft text-[17px] font-semibold text-danger-text">
                    <ThumbsDown size={22} /> No
                  </button>
                </div>
              </>
            )}
            <p className="mt-3 text-[13px] text-text-3">Need more help? Just send a new message.</p>
          </div>
        )}
      </div>

      {!atBottom && (
        <button
          type="button"
          onClick={() => toBottom(true)}
          className="pressable absolute bottom-[96px] right-4 flex h-11 w-11 items-center justify-center rounded-full bg-surface text-text shadow-lg"
          aria-label="Go to newest message"
        >
          <ArrowDown size={20} />
        </button>
      )}

      {/* Composer */}
      <div className="glass border-t px-2 pt-2" style={{ paddingBottom: viewportHeight && viewportHeight < window.innerHeight - 100 ? 8 : "calc(var(--safe-bottom) + 8px)" }}>
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => onPicked(e.target.files, cameraRef.current)} />
        <input ref={videoRef} type="file" accept="video/*" capture="environment" hidden onChange={(e) => onPicked(e.target.files, videoRef.current)} />
        <input ref={galleryRef} type="file" accept="image/*,video/*" hidden onChange={(e) => onPicked(e.target.files, galleryRef.current)} />

        {unsentError && !voice.recording && (
          <button
            type="button"
            onClick={() => requestErrorReport(unsentError)}
            className="pressable mb-2 flex w-full items-center gap-3 rounded-[16px] bg-danger-soft px-3.5 py-2.5 text-left text-danger-text"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold">Send the error you got</span>
              <span className="block truncate text-[13px] opacity-90">
                {screenLabel(unsentError.screen)} · {new Date(unsentError.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
              </span>
            </span>
            <SendHorizontal size={20} />
          </button>
        )}
        {voice.recording ? (
          <div className="flex items-center gap-2">
            <button type="button" onClick={voice.cancel} className="pressable flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-danger-soft text-danger" aria-label="Delete recording">
              <Trash2 size={24} />
            </button>
            <div className="flex h-14 flex-1 items-center gap-2.5 rounded-full bg-fill px-4">
              <span className="h-3 w-3 shrink-0 animate-pulse rounded-full bg-danger" />
              <span className="text-[17px] font-semibold tabular-nums">{clock(voice.seconds)}</span>
              <div className="flex h-8 flex-1 items-center gap-[2px] overflow-hidden">
                {voice.levels.map((l, i) => (
                  <span key={i} className="h-full min-w-[2px] flex-1 rounded-full bg-accent" style={{ transform: `scaleY(${l})` }} />
                ))}
              </div>
            </div>
            <button type="button" onClick={() => void finishVoice()} className="pressable flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-accent text-white" aria-label="Send voice message">
              <SendHorizontal size={24} />
            </button>
          </div>
        ) : (
          <div className="flex items-end gap-2">
            <button type="button" onClick={() => setAttachOpen(true)} className="pressable flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-fill text-text-2" aria-label="Send a photo or video">
              <Camera size={24} />
            </button>
            <textarea
              ref={inputRef}
              rows={1}
              value={text}
              onChange={(e) => {
                onType(e.target.value);
                e.target.style.height = "auto";
                e.target.style.height = `${Math.min(e.target.scrollHeight, 132)}px`;
              }}
              placeholder="Type a message"
              aria-label="Message"
              className="max-h-[132px] min-h-12 flex-1 resize-none rounded-[24px] bg-fill px-4 py-3 text-[17px] leading-[1.35] text-text outline-none placeholder:text-text-4"
            />
            {text.trim() ? (
              <button
                type="button"
                onClick={() => {
                  sendText(text);
                  setText("");
                  if (inputRef.current) inputRef.current.style.height = "auto";
                }}
                className="pressable flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent text-white"
                aria-label="Send"
              >
                <SendHorizontal size={22} />
              </button>
            ) : (
              <button type="button" onClick={() => void voice.start()} className="pressable flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent text-white" aria-label="Record a voice message">
                <Mic size={24} />
              </button>
            )}
          </div>
        )}
      </div>

      <Sheet open={attachOpen} onClose={() => setAttachOpen(false)} title="Send" ariaLabel="Send a photo or video">
        <div className="grid gap-2 pb-2">
          {[
            { label: "Take a photo", icon: Camera, ref: cameraRef },
            { label: "Record a video", icon: Video, ref: videoRef },
            { label: "Choose from phone", icon: ImageIcon, ref: galleryRef },
          ].map((o) => (
            <button
              key={o.label}
              type="button"
              onClick={() => o.ref.current?.click()}
              className="pressable flex h-16 items-center gap-4 rounded-[18px] bg-surface px-4 text-[18px] font-semibold shadow-[0_0_0_0.5px_var(--separator)]"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent-soft text-accent">
                <o.icon size={24} />
              </span>
              {o.label}
            </button>
          ))}
        </div>
      </Sheet>

      {lightbox && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-3" onClick={() => setLightbox(null)} role="dialog" aria-label="Photo">
          <button type="button" className="safe-top absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white" aria-label="Close">
            <X size={24} />
          </button>
          <img src={lightbox} alt="" className="max-h-full max-w-full rounded-lg object-contain" />
        </div>
      )}
    </div>
  );
};
