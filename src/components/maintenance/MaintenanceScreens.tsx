/* eslint-disable @next/next/no-img-element */
"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarClock, Check, ChevronLeft, ChevronRight, MessageCircle, Plus, Wrench, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { AlertDialog } from "@/components/ui/Dialog";
import { useToast } from "@/providers/ToastProvider";
import { SupportVoicePlayer } from "@/components/support/SupportVoicePlayer";
import { SUPPORT_CHAT_ENABLED } from "@/lib/support/supportFlags";
import {
  STATUS_UI,
  isOpen,
  useCancelMaintenance,
  useMaintenanceRequest,
  useMyMaintenanceRequests,
  type MaintenanceRequest,
  type MaintenanceStatus,
} from "@/lib/maintenance/maintenance";

const TONE: Record<string, string> = {
  accent: "bg-accent-soft text-accent",
  warning: "bg-warning-soft text-warning-text",
  success: "bg-success-soft text-success-text",
  danger: "bg-danger-soft text-danger-text",
  muted: "bg-fill text-text-3",
};

const when = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";

const Header = ({ title, onBack }: { title: string; onBack: () => void }) => (
  <header className="glass safe-top sticky top-0 z-10 flex items-center gap-1 border-b px-2 pb-2 pt-2">
    <button type="button" onClick={onBack} className="pressable flex h-11 w-11 items-center justify-center rounded-full text-accent" aria-label="Back">
      <ChevronLeft size={28} />
    </button>
    <h1 className="text-[19px] font-bold">{title}</h1>
  </header>
);

export const StatusBadge = ({ status }: { status: MaintenanceStatus }) => (
  <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[13px] font-semibold ${TONE[STATUS_UI[status].tone]}`}>
    {STATUS_UI[status].label}
  </span>
);

/** /maintenance: the driver's requests, newest first, with a big button to ask for a new one. */
export const MaintenanceListScreen = () => {
  const router = useRouter();
  const list = useMyMaintenanceRequests();
  const rows = list.data ?? [];
  return (
    <div className="min-h-dvh bg-bg pb-28">
      <Header title="Car maintenance" onBack={() => (window.history.length > 1 ? router.back() : router.replace("/home"))} />
      <div className="px-4 pt-4">
        <Link href="/maintenance/new" className="pressable flex items-center gap-4 rounded-[22px] bg-accent p-4 text-white shadow-[0_12px_28px_-12px_rgba(6,115,255,0.7)]">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/20">
            <Plus size={28} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[18px] font-bold">Ask for car repair</span>
            <span className="block text-[14px] text-white/85">Tell us what is wrong with the car</span>
          </span>
          <ChevronRight size={22} />
        </Link>

        <h2 className="mb-2 mt-6 px-1 text-[13px] font-bold uppercase tracking-wider text-text-3">My requests</h2>
        {list.isLoading ? (
          <div className="space-y-2">{[0, 1].map((i) => <div key={i} className="h-24 animate-pulse rounded-[20px] bg-fill" />)}</div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center rounded-[22px] bg-surface px-6 py-10 text-center shadow-[0_0_0_0.5px_var(--separator)]">
            <Wrench size={34} className="text-text-4" />
            <p className="mt-3 text-[16px] font-semibold">No requests yet</p>
            <p className="mt-1 text-[14px] text-text-3">When the car has a problem, tap the blue button above.</p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {rows.map((r) => <RequestRow key={r.id} r={r} />)}
          </div>
        )}
      </div>
    </div>
  );
};

const RequestRow = ({ r }: { r: MaintenanceRequest }) => (
  <Link href={`/maintenance/${r.id}`} className="pressable flex items-center gap-3 rounded-[20px] bg-surface p-4 shadow-[0_0_0_0.5px_var(--separator)]">
    <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${isOpen(r.status) ? "bg-accent-soft text-accent" : "bg-fill text-text-3"}`}>
      <Wrench size={24} />
    </span>
    <span className="min-w-0 flex-1">
      <span className="block truncate text-[16px] font-bold">{r.categoryLabel}</span>
      <span className="block truncate text-[14px] text-text-3">{r.plateNumber ?? r.requestNumber} · {when(r.createdAt)}</span>
      <span className="mt-1.5 block"><StatusBadge status={r.status} /></span>
    </span>
    <ChevronRight size={20} className="text-text-4" />
  </Link>
);

const STEPS: { status: MaintenanceStatus; label: string }[] = [
  { status: "SUBMITTED", label: "Sent" },
  { status: "ACKNOWLEDGED", label: "Seen by the team" },
  { status: "SCHEDULED", label: "Repair booked" },
  { status: "IN_PROGRESS", label: "Being fixed" },
  { status: "COMPLETED", label: "Fixed" },
];

/** /maintenance/[id]: where the request is, in big simple steps, and what the team said. */
export const MaintenanceDetailScreen = ({ id }: { id: string }) => {
  const router = useRouter();
  const toast = useToast();
  const detail = useMaintenanceRequest(id);
  const cancel = useCancelMaintenance(id);
  const [confirm, setConfirm] = useState(false);
  const r = detail.data?.request;
  const goBack = () => (window.history.length > 1 ? router.back() : router.replace("/maintenance"));

  if (!r) {
    return (
      <div className="min-h-dvh bg-bg">
        <Header title="Request" onBack={goBack} />
        <div className="flex justify-center p-10">
          {detail.isError ? <p className="text-text-3">Couldn&apos;t load this request.</p> : <span className="h-7 w-7 animate-spin rounded-full border-[3px] border-fill-strong border-t-accent" />}
        </div>
      </div>
    );
  }

  const step = STATUS_UI[r.status].step;
  const ended = !isOpen(r.status);
  const canCancel = ["SUBMITTED", "ACKNOWLEDGED", "SCHEDULED", "AWAITING_PARTS"].includes(r.status);

  return (
    <div className="min-h-dvh bg-bg pb-28">
      <Header title={r.requestNumber} onBack={goBack} />
      <div className="space-y-4 px-4 pt-4">
        <div className="rounded-[22px] bg-surface p-4 shadow-[0_0_0_0.5px_var(--separator)]">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[20px] font-bold leading-tight">{r.categoryLabel}</div>
              <div className="mt-0.5 text-[15px] text-text-3">{[r.vehicleModel, r.plateNumber].filter(Boolean).join(" · ")}</div>
            </div>
            <StatusBadge status={r.status} />
          </div>

          {r.status === "SCHEDULED" && r.scheduledFor && (
            <div className="mt-4 flex items-center gap-3 rounded-2xl bg-accent-soft p-3 text-accent">
              <CalendarClock size={24} className="shrink-0" />
              <div>
                <div className="text-[16px] font-bold">{when(r.scheduledFor)}</div>
                {r.garageName && <div className="text-[14px]">{r.garageName}</div>}
              </div>
            </div>
          )}
          {r.noteToDriver && (
            <div className="mt-4 rounded-2xl bg-fill p-3">
              <div className="text-[13px] font-semibold text-text-3">Message from the team</div>
              <p className="mt-0.5 text-[16px] leading-snug">{r.noteToDriver}</p>
            </div>
          )}
        </div>

        {/* Progress */}
        {r.status !== "DECLINED" && r.status !== "CANCELLED" && (
          <ol className="rounded-[22px] bg-surface p-4 shadow-[0_0_0_0.5px_var(--separator)]">
            {STEPS.map((s, i) => {
              const done = i < step || (i === step && r.status === "COMPLETED");
              const current = i === step && !ended;
              return (
                <li key={s.status} className="relative flex items-center gap-3 pb-4 last:pb-0">
                  {i < STEPS.length - 1 && <span className={`absolute left-[15px] top-8 h-[calc(100%-20px)] w-0.5 ${i < step ? "bg-success" : "bg-fill-strong"}`} />}
                  <span className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${done ? "bg-success text-white" : current ? "bg-accent text-white ring-4 ring-accent-soft" : "bg-fill text-text-4"}`}>
                    {done ? <Check size={18} strokeWidth={3} /> : <span className="text-[13px] font-bold">{i + 1}</span>}
                  </span>
                  <span className={`text-[16px] ${current ? "font-bold" : done ? "font-semibold" : "text-text-3"}`}>
                    {s.label}
                    {current && r.status === "AWAITING_PARTS" && " (waiting for parts)"}
                  </span>
                </li>
              );
            })}
          </ol>
        )}

        {/* What I sent */}
        <div className="rounded-[22px] bg-surface p-4 shadow-[0_0_0_0.5px_var(--separator)]">
          <div className="text-[13px] font-bold uppercase tracking-wider text-text-3">What you sent · {r.urgencyLabel}</div>
          {r.description && <p className="mt-2 whitespace-pre-wrap text-[16px] leading-snug">{r.description}</p>}
          {r.attachments.length > 0 && (
            <div className="mt-3 grid grid-cols-3 gap-2">
              {r.attachments.map((a) =>
                a.kind === "IMAGE" ? (
                  <img key={a.id} src={a.url} alt="" className="aspect-square w-full rounded-xl object-cover" />
                ) : a.kind === "VIDEO" ? (
                  <video key={a.id} src={a.url} controls playsInline className="aspect-square w-full rounded-xl bg-black object-cover" />
                ) : (
                  <div key={a.id} className="col-span-3 rounded-2xl bg-accent px-2 py-1 text-white">
                    <SupportVoicePlayer src={a.url} duration={a.durationSeconds} mine />
                  </div>
                ),
              )}
            </div>
          )}
          <div className="mt-3 text-[13px] text-text-3">Sent {when(r.createdAt)}</div>
        </div>

        {/* Updates */}
        {detail.data!.events.length > 1 && (
          <div className="rounded-[22px] bg-surface p-4 shadow-[0_0_0_0.5px_var(--separator)]">
            <div className="text-[13px] font-bold uppercase tracking-wider text-text-3">Updates</div>
            <ul className="mt-2 space-y-3">
              {[...detail.data!.events].reverse().map((e) => (
                <li key={e.id} className="text-[15px]">
                  <span className="font-semibold">{e.status ? (e.status === "SUBMITTED" ? "You sent the request" : STATUS_UI[e.status].label) : "Update"}</span>
                  {e.actorType === "STAFF" && e.actorName && <span className="text-text-3"> · {e.actorName.split(" ")[0]}</span>}
                  <span className="block text-[13px] text-text-3">{when(e.createdAt)}</span>
                  {e.note && <span className="mt-0.5 block leading-snug">{e.note}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="grid gap-2.5">
          {SUPPORT_CHAT_ENABLED && (
            <Button fullWidth variant="secondary" icon={<MessageCircle size={20} />} onClick={() => router.push("/messages")}>
              Chat with support
            </Button>
          )}
          {canCancel && (
            <Button fullWidth variant="ghost" icon={<X size={20} />} onClick={() => setConfirm(true)}>
              Cancel this request
            </Button>
          )}
        </div>
      </div>

      <AlertDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Cancel this request?"
        message="Only cancel if the car no longer needs fixing."
        confirmText="Yes, cancel it"
        cancelText="Keep it"
        confirmVariant="danger"
        confirmLoading={cancel.isPending}
        onConfirm={() =>
          cancel.mutate(undefined, {
            onSuccess: () => {
              setConfirm(false);
              toast.success("Request cancelled");
            },
            onError: () => toast.error("Couldn't cancel. Please try again."),
          })
        }
      />
    </div>
  );
};
