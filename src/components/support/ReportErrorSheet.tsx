"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, MessageCircle, SendHorizontal, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Sheet } from "@/components/ui/Dialog";
import { useToast } from "@/providers/ToastProvider";
import {
  markReported,
  onErrorReportRequested,
  screenLabel,
  type AppErrorRecord,
} from "@/lib/support/appErrors";
import { SUPPORT_CONVERSATION_QUERY_KEY, newClientId, supportApi, upsertSupportMessage } from "@/lib/support/supportChat";
import { SUPPORT_CHAT_ENABLED } from "@/lib/support/supportFlags";

const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/**
 * "Send this to support" for an app error: what the driver was doing, what the app said and when, plus the
 * request id so staff can see exactly what went wrong on the server. Then: back to what they were doing, or
 * open the chat and wait. Mounted once in AppShell; opened from error banners and the Help chat.
 */
export const ReportErrorSheet = () => {
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [record, setRecord] = useState<AppErrorRecord | null>(null);
  const [shown, setShown] = useState<string | undefined>();
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [clientId, setClientId] = useState(newClientId);

  useEffect(
    () =>
      onErrorReportRequested((r, shownMessage) => {
        setRecord(r);
        setShown(shownMessage);
        setNote("");
        setSent(false);
        setClientId(newClientId());
      }),
    [],
  );

  if (!SUPPORT_CHAT_ENABLED) return null;

  const close = () => setRecord(null);
  const message = shown || record?.message || "Something went wrong.";

  const send = async () => {
    if (!record) return;
    setSending(true);
    try {
      const saved = await supportApi.reportError({
        clientId,
        requestId: record.requestId,
        screen: screenLabel(record.screen),
        message,
        method: record.method,
        apiPath: record.apiPath,
        httpStatus: record.status,
        errorCode: record.code,
        occurredAt: new Date(record.at).toISOString(),
        note: note.trim() || undefined,
      });
      markReported(record.key);
      upsertSupportMessage(queryClient, saved);
      void queryClient.invalidateQueries({ queryKey: SUPPORT_CONVERSATION_QUERY_KEY });
      setSent(true);
    } catch {
      toast.show({ type: "error", title: "Couldn't send", message: "Check your internet and try again.", onPress: () => undefined });
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet open={!!record} onClose={close} title={sent ? undefined : "Send this problem to support"} ariaLabel="Send this problem to support">
      {record && !sent && (
        <div className="space-y-4 pb-2">
          <div className="rounded-[18px] bg-danger-soft p-3.5">
            <div className="flex items-start gap-2.5 text-danger-text">
              <TriangleAlert size={20} className="mt-0.5 shrink-0" />
              <div className="min-w-0">
                <div className="text-[16px] font-bold">{screenLabel(record.screen)}</div>
                <p className="mt-0.5 text-[16px] leading-snug text-text">“{message}”</p>
                <p className="mt-1 text-[13px] text-text-3">
                  {time(record.at)}
                  {record.requestId ? ` · Code ${record.requestId.slice(-6)}` : ""}
                </p>
              </div>
            </div>
          </div>
          <p className="text-[16px] leading-snug">
            We will send this to the support team so they can see what went wrong. They will reply in the Help chat.
          </p>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            maxLength={1000}
            placeholder="What were you trying to do? (optional)"
            className="w-full resize-none rounded-[16px] bg-fill px-4 py-3 text-[17px] text-text outline-none placeholder:text-text-4 focus:ring-2 focus:ring-accent"
          />
          <Button fullWidth loading={sending} icon={<SendHorizontal size={20} />} onClick={() => void send()}>
            Send to support
          </Button>
        </div>
      )}

      {record && sent && (
        <div className="flex flex-col items-center pb-2 pt-2 text-center">
          <span className="anim-scale-in flex h-20 w-20 items-center justify-center rounded-full bg-success-soft text-success">
            <CheckCircle2 size={44} />
          </span>
          <h2 className="mt-4 text-[22px] font-bold">Sent to support</h2>
          <p className="mt-1.5 max-w-xs text-[16px] leading-snug text-text-2">
            Support will reply in the Help chat. You can go back, or wait in the chat.
          </p>
          <div className="mt-6 grid w-full gap-2.5">
            <Button fullWidth icon={<ArrowLeft size={20} />} onClick={close}>
              {pathname.startsWith("/messages") ? "Done" : "Go back"}
            </Button>
            {!pathname.startsWith("/messages") && (
              <Button
                fullWidth
                variant="secondary"
                icon={<MessageCircle size={20} />}
                onClick={() => {
                  close();
                  router.push("/messages");
                }}
              >
                Open the chat
              </Button>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
};
