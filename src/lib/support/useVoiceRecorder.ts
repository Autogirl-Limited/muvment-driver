"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const TYPES = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus", "audio/webm", "audio/aac"];
const MAX_SECONDS = 5 * 60;
const BARS = 28;

export type VoiceNote = { file: File; mime: string; seconds: number };

function pickType() {
  if (typeof MediaRecorder === "undefined") return undefined;
  return TYPES.find((t) => MediaRecorder.isTypeSupported?.(t));
}

/** Records a voice note with the microphone, with a live level meter. */
export function useVoiceRecorder() {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => Array(BARS).fill(0.08));
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAt = useRef(0);
  const rafRef = useRef<number | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const resolveRef = useRef<((note: VoiceNote | null) => void) | null>(null);
  const cancelledRef = useRef(false);

  const cleanup = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (tickRef.current) clearInterval(tickRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    void audioCtxRef.current?.close().catch(() => undefined);
    audioCtxRef.current = null;
    streamRef.current = null;
    recorderRef.current = null;
    setRecording(false);
  }, []);

  useEffect(() => cleanup, [cleanup]);

  const start = useCallback(async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Voice notes aren't supported in this browser.");
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      streamRef.current = stream;
      const mimeType = pickType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 32_000 } : undefined);
      recorderRef.current = recorder;
      chunksRef.current = [];
      cancelledRef.current = false;
      recorder.ondataavailable = (e) => e.data.size && chunksRef.current.push(e.data);
      recorder.onstop = () => {
        const mime = (recorder.mimeType || mimeType || "audio/webm").split(";")[0];
        const secs = Math.max(1, Math.round((Date.now() - startedAt.current) / 1000));
        const blob = new Blob(chunksRef.current, { type: mime });
        const ext = mime.includes("mp4") || mime.includes("aac") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm";
        const note = cancelledRef.current || blob.size === 0
          ? null
          : { file: new File([blob], `voice.${ext}`, { type: mime }), mime, seconds: secs };
        cleanup();
        resolveRef.current?.(note);
        resolveRef.current = null;
      };

      // Live level meter.
      try {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new Ctx();
        audioCtxRef.current = ctx;
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        let last = 0;
        const loop = (t: number) => {
          rafRef.current = requestAnimationFrame(loop);
          if (t - last < 90) return;
          last = t;
          analyser.getByteTimeDomainData(data);
          let peak = 0;
          for (const v of data) peak = Math.max(peak, Math.abs(v - 128) / 128);
          setLevels((prev) => [...prev.slice(1), Math.min(1, 0.08 + peak * 1.8)]);
        };
        rafRef.current = requestAnimationFrame(loop);
      } catch {
        // The meter is decoration; recording works without it.
      }

      startedAt.current = Date.now();
      setSeconds(0);
      tickRef.current = setInterval(() => {
        const s = Math.floor((Date.now() - startedAt.current) / 1000);
        setSeconds(s);
        if (s >= MAX_SECONDS && recorderRef.current?.state === "recording") recorderRef.current.stop();
      }, 250);
      recorder.start(1000);
      setRecording(true);
      return true;
    } catch (e) {
      cleanup();
      const denied = e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "SecurityError");
      setError(denied ? "Allow the microphone to record a voice note." : "Couldn't start the microphone.");
      return false;
    }
  }, [cleanup]);

  /** Stops and returns the note (null when cancelled or empty). */
  const stop = useCallback(
    () =>
      new Promise<VoiceNote | null>((resolve) => {
        const recorder = recorderRef.current;
        if (!recorder || recorder.state === "inactive") {
          resolve(null);
          return;
        }
        resolveRef.current = resolve;
        recorder.stop();
      }),
    [],
  );

  const cancel = useCallback(() => {
    cancelledRef.current = true;
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    else cleanup();
  }, [cleanup]);

  return { recording, seconds, levels, error, start, stop, cancel, maxSeconds: MAX_SECONDS };
}
