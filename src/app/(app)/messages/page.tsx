import type { Metadata } from "next";
import { SupportChatScreen } from "@/components/support/SupportChatScreen";

export const metadata: Metadata = { title: "Help" };

export default function MessagesPage() {
  return <SupportChatScreen />;
}
