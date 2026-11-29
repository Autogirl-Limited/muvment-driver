import type { Metadata } from "next";
import { MaintenanceWizard } from "@/components/maintenance/MaintenanceWizard";

export const metadata: Metadata = { title: "Ask for car repair" };

export default function NewMaintenancePage() {
  return <MaintenanceWizard />;
}
