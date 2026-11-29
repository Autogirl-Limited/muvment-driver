"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";

const BARS = 30;

const clock = (s?: number | null) => {
  if (s == null || !Number.isFinite(s) || s < 0) return "0:00";
  const r = Math.round(s);
  return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, "0")}`;
};

function shape(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return Array.from({ length: BARS }, (_, i) => {
    h = Math.imul(h ^ (h >>> 13), 1274126177) + i;
    return 0.25 + (((h >>> 0) % 1000) / 1000) * 0.75;
  });
}

/** Big, easy voice-note player: one large play button and a waveform you can tap to jump. */
export const SupportVoicePlayer = ({ src, duration, mine }: { src: string; duration?: number | null; mine: boolean }) => {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [total, setTotal] = useState(duration ?? 0);
  const bars = useMemo(() => shape(src), [src]);

  useEffect(() => {
    const a = ref.current;
    if (!a) return;
    const time = () => setCurrent(a.currentTime);
    const meta = () => Number.isFinite(a.duration) && a.duration > 0 && setTotal(a.duration);
    const end = () => {
      setPlaying(false);
      setCurrent(0);
    };
    const pause = () => setPlaying(false);
    const play = () => setPlaying(true);
    a.addEventListener("timeupdate", time);
    a.addEventListener("loadedmetadata", meta);
    a.addEventListener("durationchange", meta);
    a.addEventListener("ended", end);
    a.addEventListener("pause", pause);
    a.addEventListener("play", play);
    return () => {
      a.removeEventListener("timeupdate", time);
      a.removeEventListener("loadedmetadata", meta);
      a.removeEventListener("durationchange", meta);
      a.removeEventListener("ended", end);
      a.removeEventListener("pause", pause);
      a.removeEventListener("play", play);
    };
  }, []);

  const toggle = () => {
    const a = ref.current;
    if (!a) return;
    if (a.paused) {
      document.querySelectorAll("audio[data-support-voice]").forEach((el) => el !== a && (el as HTMLAudioElement).pause());
      void a.play().catch(() => undefined);
    } else a.pause();
  };

  const seek = (e: React.MouseEvent<HTMLDivElement>) => {
    const a = ref.current;
    if (!a || !total) return;
    const r = e.currentTarget.getBoundingClientRect();
    a.currentTime = Math.max(0, Math.min(total, ((e.clientX - r.left) / r.width) * total));
  };

  const progress = total ? current / total : 0;

  return (
    <div className="flex min-w-[210px] items-center gap-2.5 py-0.5">
      <audio ref={ref} src={src} preload="metadata" data-support-voice />
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Pause" : "Play voice message"}
        className="pressable flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
        style={mine ? { background: "#ffffff", color: "var(--accent)" } : { background: "var(--accent)", color: "#ffffff" }}
      >
        {playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" className="ml-0.5" />}
      </button>
      <div className="flex h-8 flex-1 cursor-pointer items-center gap-[2px]" onClick={seek}>
        {bars.map((h, i) => (
          <span
            key={i}
            className="min-w-[2px] flex-1 rounded-full bg-current transition-opacity"
            style={{ height: `${h * 100}%`, opacity: i / BARS < progress ? 0.95 : 0.3 }}
          />
        ))}
      </div>
      <span className="min-w-[34px] text-[12px] tabular-nums opacity-80">{clock(playing || current > 0 ? current : total)}</span>
    </div>
  );
};
