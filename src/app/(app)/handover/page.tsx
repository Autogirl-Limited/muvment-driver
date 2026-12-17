import type { Metadata } from "next";
import { HandoverListScreen } from "@/components/handover/HandoverListScreen";

export const metadata: Metadata = { title: "Handovers" };

export default function HandoverListPage() {
  return <HandoverListScreen />;
}
