import type { Metadata } from "next";
import { MaintenanceDetailScreen } from "@/components/maintenance/MaintenanceScreens";

export const metadata: Metadata = { title: "Maintenance request" };

export default async function MaintenanceRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MaintenanceDetailScreen id={id} />;
}
