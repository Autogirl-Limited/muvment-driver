/* eslint-disable @next/next/no-img-element */
"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  BatteryWarning,
  Camera,
  CarFront,
  Check,
  CheckCircle2,
  ChevronLeft,
  CircleDot,
  Cog,
  Disc,
  Droplet,
  Gauge,
  Image as ImageIcon,
  Lightbulb,
  Mic,
  RotateCw,
  Snowflake,
  Square,
  Trash2,
  Video,
  Wrench,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/providers/ToastProvider";
import { newClientId } from "@/lib/support/supportChat";
import { prepareSupportFile, uploadSupportFile } from "@/lib/support/supportUpload";
import { useVoiceRecorder } from "@/lib/support/useVoiceRecorder";
import { SupportVoicePlayer } from "@/components/support/SupportVoicePlayer";
import {
  useCreateMaintenance,
  useMaintenanceContext,
  type MaintenanceCategory,
  type MaintenanceRequest,
  type MaintenanceUrgency,
} from "@/lib/maintenance/maintenance";

const CATEGORIES: { id: MaintenanceCategory; label: string; icon: typeof Cog; tint: string }[] = [
  { id: "ENGINE", label: "Engine / won't start", icon: Cog, tint: "bg-[#fef3f2] text-[#d92d20]" },
  { id: "TYRES", label: "Tyres", icon: CircleDot, tint: "bg-[#f2f4f7] text-[#344054]" },
  { id: "BRAKES", label: "Brakes", icon: Disc, tint: "bg-[#fff6ed] text-[#c4320a]" },
  { id: "BATTERY", label: "Battery", icon: BatteryWarning, tint: "bg-[#fffaeb] text-[#b54708]" },
  { id: "AIR_CONDITIONING", label: "AC", icon: Snowflake, tint: "bg-[#eff8ff] text-[#175cd3]" },
  { id: "WARNING_LIGHT", label: "Warning light", icon: AlertTriangle, tint: "bg-[#fef3f2] text-[#b42318]" },
  { id: "OIL_SERVICE", label: "Oil / servicing", icon: Droplet, tint: "bg-[#f4f3ff] text-[#5925dc]" },
  { id: "LIGHTS_ELECTRICAL", label: "Lights / electrical", icon: Lightbulb, tint: "bg-[#fefbe8] text-[#a15c07]" },
  { id: "BODY_DAMAGE", label: "Body damage / accident", icon: CarFront, tint: "bg-[#fdf2fa] text-[#c11574]" },
  { id: "OTHER", label: "Something else", icon: Wrench, tint: "bg-[#e8f1ff] text-[#0673ff]" },
];

const URGENCY: { id: MaintenanceUrgency; title: string; detail: string; dot: string; ring: string }[] = [
  { id: "CANNOT_DRIVE", title: "Urgent", detail: "The car can't move, or it is not safe to drive.", dot: "bg-danger", ring: "ring-danger" },
  { id: "SOON", title: "Soon", detail: "I can still drive, but it needs fixing in the next few days.", dot: "bg-warning", ring: "ring-warning" },
  { id: "CAN_WAIT", title: "It can wait", detail: "Small problem. Fix it when there is time.", dot: "bg-success", ring: "ring-success" },
];

type Attachment = { key: string; file: File; url: string; kind: "IMAGE" | "VIDEO" | "AUDIO"; seconds?: number; progress: number; uploaded?: string; failed?: boolean };

const STEPS = ["What is wrong?", "How bad is it?", "Tell us more", "Check and send"];
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/**
 * Asking for the car to be fixed, in four big, simple steps. The driver's name, plate number and car model are
 * filled in from their account; the driver only says what is wrong (tap, talk, photos).
 */
export const MaintenanceWizard = () => {
  const router = useRouter();
  const toast = useToast();
  const context = useMaintenanceContext();
  const create = useCreateMaintenance();
  const voice = useVoiceRecorder();
  const [step, setStep] = useState(0);
  const [category, setCategory] = useState<MaintenanceCategory | null>(null);
  const [urgency, setUrgency] = useState<MaintenanceUrgency | null>(null);
  const [description, setDescription] = useState("");
  const [odometer, setOdometer] = useState("");
  const [plate, setPlate] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [clientId] = useState(newClientId);
  const [sent, setSent] = useState<MaintenanceRequest | null>(null);

  useEffect(() => {
    if (voice.error) toast.error(voice.error);
  }, [voice.error, toast]);

  const car = context.data?.vehicle;
  const uploading = files.some((f) => !f.uploaded && !f.failed);
  const hasVoice = files.some((f) => f.kind === "AUDIO");
  const canContinue = !!description.trim() || files.some((f) => !f.failed);

  const upload = async (a: Attachment) => {
    setFiles((list) => list.map((f) => (f.key === a.key ? { ...f, failed: false, progress: 0 } : f)));
    try {
      const url = await uploadSupportFile(a.file, (p) => setFiles((list) => list.map((f) => (f.key === a.key ? { ...f, progress: p } : f))));
      setFiles((list) => list.map((f) => (f.key === a.key ? { ...f, uploaded: url, progress: 100 } : f)));
    } catch {
      setFiles((list) => list.map((f) => (f.key === a.key ? { ...f, failed: true } : f)));
    }
  };

  const add = async (raw: File, kind: Attachment["kind"], seconds?: number) => {
    if (files.length >= 6) {
      toast.error("You can add up to 6 photos, videos or voice messages.");
      return;
    }
    if (kind === "VIDEO" && raw.size > 60 * 1024 * 1024) {
      toast.error("This video is too long. Please record a shorter one (under 1 minute).");
      return;
    }
    const file = kind === "IMAGE" ? await prepareSupportFile(raw) : raw;
    const a: Attachment = { key: newClientId(), file, url: URL.createObjectURL(file), kind, seconds, progress: 0 };
    setFiles((list) => [...list, a]);
    void upload(a);
  };

  const pick = (accept: string, capture?: "environment") => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    if (capture) input.setAttribute("capture", capture);
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return;
      if (f.type.startsWith("video/")) void add(f, "VIDEO");
      else if (f.type.startsWith("image/")) void add(f, "IMAGE");
      else toast.error("Please choose a photo or a video.");
    };
    input.click();
  };

  const stopVoice = async () => {
    const note = await voice.stop();
    if (note) void add(note.file, "AUDIO", note.seconds);
  };

  const submit = () => {
    if (!category || !urgency) return;
    const km = Number(odometer.replace(/[^0-9]/g, ""));
    create.mutate(
      {
        clientId,
        category,
        urgency,
        description: description.trim() || undefined,
        odometerKm: odometer && Number.isFinite(km) ? km : undefined,
        plateNumber: !car ? plate.trim() || undefined : undefined,
        attachments: files
          .filter((f) => f.uploaded)
          .map((f) => ({ url: f.uploaded!, mime: f.file.type, sizeBytes: f.file.size, durationSeconds: f.seconds })),
      },
      {
        onSuccess: (r) => setSent(r),
        onError: () => toast.error("Couldn't send. Check your internet and try again."),
      },
    );
  };

  const back = () => {
    if (step === 0) router.back();
    else setStep((s) => s - 1);
  };

  const categoryMeta = useMemo(() => CATEGORIES.find((c) => c.id === category), [category]);

  // ---------------------------------------------------------------- sent
  if (sent) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-bg px-6 text-center safe-top safe-bottom">
        <span className="anim-scale-in flex h-24 w-24 items-center justify-center rounded-full bg-success-soft text-success">
          <CheckCircle2 size={56} strokeWidth={2.2} />
        </span>
        <h1 className="mt-6 text-[26px] font-bold leading-tight">Request sent!</h1>
        <p className="mt-2 max-w-xs text-[17px] leading-snug text-text-2">
          The team has your request <strong className="text-text">{sent.requestNumber}</strong>. We will tell you here when they reply.
        </p>
        <div className="mt-8 grid w-full max-w-sm gap-3">
          <Button fullWidth onClick={() => router.replace(`/maintenance/${sent.id}`)}>See my request</Button>
          <Button fullWidth variant="secondary" onClick={() => router.replace("/home")}>Go home</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      {/* Header + progress */}
      <header className="glass safe-top sticky top-0 z-10 border-b px-2 pb-3 pt-2">
        <div className="flex items-center gap-1">
          <button type="button" onClick={back} className="pressable flex h-11 w-11 items-center justify-center rounded-full text-accent" aria-label="Back">
            <ChevronLeft size={28} />
          </button>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-semibold text-text-3">Car maintenance · Step {step + 1} of 4</div>
            <div className="text-[19px] font-bold leading-tight">{STEPS[step]}</div>
          </div>
        </div>
        <div className="mt-2 flex gap-1.5 px-3">
          {STEPS.map((_, i) => (
            <span key={i} className={`h-1.5 flex-1 rounded-full transition-colors ${i <= step ? "bg-accent" : "bg-fill-strong"}`} />
          ))}
        </div>
      </header>

      <main className="flex-1 px-4 pb-32 pt-4">
        {/* Step 1: what is wrong */}
        {step === 0 && (
          <div className="anim-fade-in grid grid-cols-2 gap-2.5">
            {CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setCategory(c.id);
                  setStep(1);
                }}
                className={`pressable flex min-h-[112px] flex-col items-start justify-between gap-2 rounded-[20px] bg-surface p-3.5 text-left shadow-[0_0_0_0.5px_var(--separator)] ${
                  category === c.id ? "ring-2 ring-accent" : ""
                }`}
              >
                <span className={`flex h-12 w-12 items-center justify-center rounded-2xl ${c.tint}`}>
                  <c.icon size={26} />
                </span>
                <span className="text-[16px] font-semibold leading-tight">{c.label}</span>
              </button>
            ))}
          </div>
        )}

        {/* Step 2: how urgent */}
        {step === 1 && (
          <div className="anim-fade-in grid gap-3">
            {URGENCY.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => {
                  setUrgency(u.id);
                  setStep(2);
                }}
                className={`pressable flex items-center gap-4 rounded-[22px] bg-surface p-4 text-left shadow-[0_0_0_0.5px_var(--separator)] ${
                  urgency === u.id ? `ring-2 ${u.ring}` : ""
                }`}
              >
                <span className={`h-5 w-5 shrink-0 rounded-full ${u.dot}`} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[19px] font-bold">{u.title}</span>
                  <span className="block text-[15px] leading-snug text-text-2">{u.detail}</span>
                </span>
              </button>
            ))}
            <p className="px-1 text-[14px] text-text-3">If the car is not safe, park it somewhere safe first.</p>
          </div>
        )}

        {/* Step 3: tell us more */}
        {step === 2 && (
          <div className="anim-fade-in space-y-4">
            <div className="rounded-[22px] bg-surface p-4 text-center shadow-[0_0_0_0.5px_var(--separator)]">
              {voice.recording ? (
                <>
                  <div className="flex items-center justify-center gap-2 text-[22px] font-bold tabular-nums">
                    <span className="h-3 w-3 animate-pulse rounded-full bg-danger" /> {clock(voice.seconds)}
                  </div>
                  <div className="mx-auto mt-3 flex h-10 max-w-[260px] items-center gap-[2px]">
                    {voice.levels.map((l, i) => (
                      <span key={i} className="h-full flex-1 rounded-full bg-accent" style={{ transform: `scaleY(${l})` }} />
                    ))}
                  </div>
                  <div className="mt-4 flex items-center justify-center gap-4">
                    <button type="button" onClick={voice.cancel} className="pressable flex h-14 w-14 items-center justify-center rounded-full bg-danger-soft text-danger" aria-label="Delete recording">
                      <Trash2 size={24} />
                    </button>
                    <button type="button" onClick={() => void stopVoice()} className="pressable flex h-20 w-20 items-center justify-center rounded-full bg-accent text-white" aria-label="Stop and keep recording">
                      <Square size={28} fill="currentColor" />
                    </button>
                  </div>
                  <p className="mt-3 text-[15px] text-text-2">Talking… tap the square when you finish</p>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void voice.start()}
                    className="pressable mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-accent text-white shadow-[0_12px_28px_-10px_rgba(6,115,255,0.7)]"
                    aria-label="Record a voice message"
                  >
                    <Mic size={40} />
                  </button>
                  <p className="mt-3 text-[17px] font-semibold">{hasVoice ? "Record another voice message" : "Tap and tell us what happened"}</p>
                  <p className="text-[14px] text-text-3">You can talk in any language</p>
                </>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              {[
                { label: "Photo", icon: Camera, onClick: () => pick("image/*", "environment") },
                { label: "Video", icon: Video, onClick: () => pick("video/*", "environment") },
                { label: "Gallery", icon: ImageIcon, onClick: () => pick("image/*,video/*") },
              ].map((b) => (
                <button key={b.label} type="button" onClick={b.onClick} className="pressable flex h-[88px] flex-col items-center justify-center gap-1.5 rounded-[20px] bg-surface text-[15px] font-semibold shadow-[0_0_0_0.5px_var(--separator)]">
                  <b.icon size={26} className="text-accent" />
                  {b.label}
                </button>
              ))}
            </div>

            {files.length > 0 && (
              <div className="space-y-2">
                {files.map((f) => (
                  <div key={f.key} className="flex items-center gap-3 rounded-[18px] bg-surface p-2.5 shadow-[0_0_0_0.5px_var(--separator)]">
                    {f.kind === "IMAGE" && <img src={f.url} alt="" className="h-14 w-14 rounded-xl object-cover" />}
                    {f.kind === "VIDEO" && <video src={f.url} muted playsInline className="h-14 w-14 rounded-xl bg-black object-cover" />}
                    {f.kind === "AUDIO" ? (
                      <div className="min-w-0 flex-1 rounded-2xl bg-accent px-2 py-1 text-white">
                        <SupportVoicePlayer src={f.url} duration={f.seconds} mine />
                      </div>
                    ) : (
                      <span className="min-w-0 flex-1 text-[15px] font-semibold">{f.kind === "IMAGE" ? "Photo" : "Video"}</span>
                    )}
                    {f.failed ? (
                      <button type="button" onClick={() => void upload(f)} className="pressable flex items-center gap-1 rounded-full bg-danger-soft px-3 py-2 text-[13px] font-semibold text-danger">
                        <RotateCw size={14} /> Retry
                      </button>
                    ) : f.uploaded ? (
                      <Check size={20} className="text-success" aria-label="Ready" />
                    ) : (
                      <span className="text-[13px] font-semibold tabular-nums text-text-3">{f.progress}%</span>
                    )}
                    <button type="button" onClick={() => setFiles((l) => l.filter((x) => x.key !== f.key))} className="pressable flex h-10 w-10 items-center justify-center rounded-full text-text-3" aria-label="Remove">
                      <X size={20} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <label className="block">
              <span className="mb-1.5 block px-1 text-[15px] font-semibold text-text-2">Or type it (optional)</span>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                maxLength={4000}
                placeholder="Example: The brakes make noise when I stop"
                className="w-full resize-none rounded-[18px] bg-surface px-4 py-3 text-[17px] leading-snug text-text shadow-[0_0_0_0.5px_var(--separator)] outline-none placeholder:text-text-4 focus:ring-2 focus:ring-accent"
              />
            </label>

            <label className="flex items-center gap-3 rounded-[18px] bg-surface px-4 py-3 shadow-[0_0_0_0.5px_var(--separator)]">
              <Gauge size={22} className="shrink-0 text-text-3" />
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold">Kilometres on the car</span>
                <span className="block text-[13px] text-text-3">Optional. Look at the dashboard.</span>
              </span>
              <input
                inputMode="numeric"
                value={odometer}
                onChange={(e) => setOdometer(e.target.value.replace(/[^0-9]/g, "").slice(0, 7))}
                placeholder="54000"
                className="w-28 rounded-xl bg-fill px-3 py-2 text-right text-[17px] tabular-nums outline-none"
                aria-label="Kilometres"
              />
            </label>
          </div>
        )}

        {/* Step 4: check and send */}
        {step === 3 && (
          <div className="anim-fade-in space-y-4">
            <div className="overflow-hidden rounded-[22px] bg-surface shadow-[0_0_0_0.5px_var(--separator)]">
              <div className="bg-navy px-4 py-3 text-[13px] font-bold tracking-wider text-white">VEHICLE MAINTENANCE REQUEST</div>
              <dl className="divide-y divide-separator px-4">
                <Row label="Driver's name" value={context.data?.driverName ?? "…"} />
                {car ? (
                  <>
                    <Row label="Plate number" value={car.plateNumber ?? "—"} />
                    <Row label="Car model" value={car.model ?? "—"} />
                  </>
                ) : (
                  <div className="py-3">
                    <dt className="text-[14px] text-text-3">Plate number</dt>
                    <dd className="mt-1">
                      <input
                        value={plate}
                        onChange={(e) => setPlate(e.target.value.toUpperCase().slice(0, 20))}
                        placeholder="Type the plate number"
                        className="w-full rounded-xl bg-fill px-3 py-2.5 text-[17px] font-semibold uppercase outline-none"
                      />
                      <span className="mt-1 block text-[13px] text-text-3">No car is assigned to you, so tell us which car.</span>
                    </dd>
                  </div>
                )}
                <Row label="Problem" value={categoryMeta?.label ?? ""} onEdit={() => setStep(0)} />
                <Row label="How urgent" value={URGENCY.find((u) => u.id === urgency)?.title ?? ""} onEdit={() => setStep(1)} />
                <Row
                  label="Details"
                  value={[
                    description.trim() ? `“${description.trim()}”` : null,
                    files.filter((f) => f.kind === "AUDIO").length ? `🎤 ${files.filter((f) => f.kind === "AUDIO").length} voice` : null,
                    files.filter((f) => f.kind === "IMAGE").length ? `📷 ${files.filter((f) => f.kind === "IMAGE").length} photo` : null,
                    files.filter((f) => f.kind === "VIDEO").length ? `🎥 ${files.filter((f) => f.kind === "VIDEO").length} video` : null,
                  ].filter(Boolean).join(" · ")}
                  onEdit={() => setStep(2)}
                />
              </dl>
            </div>
            <p className="px-1 text-[14px] text-text-3">
              Your name, phone and car are sent from your account. The team will see this straight away.
            </p>
          </div>
        )}
      </main>

      {/* Bottom action */}
      {step >= 2 && (
        <div className="glass fixed inset-x-0 bottom-0 z-10 border-t px-4 pt-3" style={{ paddingBottom: "calc(var(--safe-bottom) + 12px)" }}>
          {step === 2 ? (
            <Button fullWidth disabled={!canContinue || voice.recording} onClick={() => setStep(3)}>
              {canContinue ? "Next" : "Talk, add a photo or type first"}
            </Button>
          ) : (
            <Button fullWidth loading={create.isPending} disabled={uploading || (!car && !plate.trim())} onClick={submit}>
              {uploading ? "Uploading…" : "Send request"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
};

const Row = ({ label, value, onEdit }: { label: string; value: string; onEdit?: () => void }) => (
  <div className="flex items-start gap-3 py-3">
    <dt className="w-28 shrink-0 text-[14px] text-text-3">{label}</dt>
    <dd className="min-w-0 flex-1 break-words text-[16px] font-semibold">{value || "—"}</dd>
    {onEdit && (
      <button type="button" onClick={onEdit} className="pressable shrink-0 rounded-full px-2 py-1 text-[14px] font-semibold text-accent">
        Change
      </button>
    )}
  </div>
);
