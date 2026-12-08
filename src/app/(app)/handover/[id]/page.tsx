import type { Metadata } from "next";
import { HandoverDetailScreen } from "@/components/handover/HandoverDetailScreen";

export const metadata: Metadata = { title: "Handover" };

export default async function HandoverPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <HandoverDetailScreen id={decodeURIComponent(id)} />;
}
