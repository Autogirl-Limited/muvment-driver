/* eslint-disable @next/next/no-img-element */
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, MessageCircle, SendHorizontal } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Sheet } from "@/components/ui/Dialog";
import { useToast } from "@/providers/ToastProvider";
import {
  SUPPORT_CONVERSATION_QUERY_KEY,
  newClientId,
  supportApi,
  upsertSupportMessage,
} from "@/lib/support/supportChat";

export type AskSupportIssue = {
  checklistType: "PRE_TRIP" | "POST_TRIP";
  /** e.g. "Front photo". */
  stepLabel: string;
  imageUrl?: string;
  /** The plain message the app showed the driver. */
  appMessage: string;
};

/**
 * "Ask support for help" from a pilot report: sends the photo and what the app said to the Help chat in one tap.
 * Afterwards the driver chooses: go back to the report and keep going, or open the chat and wait for support.
 */
export const AskSupportSheet = ({ issue, onClose }: { issue: AskSupportIssue | null; onClose: () => void }) => {
  const router = useRouter();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [clientId, setClientId] = useState(newClientId);

  useEffect(() => {
    if (issue) {
      setNote("");
      setSent(false);
      setClientId(newClientId());
    }
  }, [issue]);

  const send = async () => {
    if (!issue) return;
    setSending(true);
    try {
      const message = await supportApi.reportChecklistIssue({
        clientId,
        checklistType: issue.checklistType,
        stepLabel: issue.stepLabel,
        imageUrl: issue.imageUrl,
        appMessage: issue.appMessage,
        note: note.trim() || undefined,
      });
      upsertSupportMessage(queryClient, message);
      void queryClient.invalidateQueries({ queryKey: SUPPORT_CONVERSATION_QUERY_KEY });
      setSent(true);
    } catch {
      toast.error("Couldn't send. Check your internet and try again.");
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet open={!!issue} onClose={onClose} title={sent ? undefined : "Ask support for help"} ariaLabel="Ask support for help">
      {issue && !sent && (
        <div className="space-y-4 pb-2">
          <div className="flex gap-3 rounded-[18px] bg-fill p-3">
            {issue.imageUrl && <img src={issue.imageUrl} alt="" className="h-20 w-20 shrink-0 rounded-xl object-cover" />}
            <div className="min-w-0">
              <div className="text-[15px] font-semibold">{issue.stepLabel}</div>
              <p className="mt-1 text-[15px] leading-snug text-text-2">“{issue.appMessage}”</p>
            </div>
          </div>
          <p className="text-[16px] leading-snug">
            We will send this {issue.imageUrl ? "photo and message" : "message"} to the support team. They will reply in the Help chat.
          </p>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            maxLength={1000}
            placeholder="Want to add something? (optional)"
            className="w-full resize-none rounded-[16px] bg-fill px-4 py-3 text-[17px] text-text outline-none placeholder:text-text-4 focus:ring-2 focus:ring-accent"
          />
          <Button fullWidth loading={sending} icon={<SendHorizontal size={20} />} onClick={() => void send()}>
            Send to support
          </Button>
        </div>
      )}

      {issue && sent && (
        <div className="flex flex-col items-center pb-2 pt-2 text-center">
          <span className="anim-scale-in flex h-20 w-20 items-center justify-center rounded-full bg-success-soft text-success">
            <CheckCircle2 size={44} />
          </span>
          <h2 className="mt-4 text-[22px] font-bold">Sent to support</h2>
          <p className="mt-1.5 max-w-xs text-[16px] leading-snug text-text-2">
            Support will reply in the Help chat. You can go back to your report, or wait in the chat.
          </p>
          <div className="mt-6 grid w-full gap-2.5">
            <Button fullWidth icon={<ArrowLeft size={20} />} onClick={onClose}>
              Go back to my report
            </Button>
            <Button fullWidth variant="secondary" icon={<MessageCircle size={20} />} onClick={() => router.push("/messages")}>
              Open the chat
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  );
};
