import type { Metadata } from "next";
import { MaintenanceListScreen } from "@/components/maintenance/MaintenanceScreens";

export const metadata: Metadata = { title: "Car maintenance" };

export default function MaintenancePage() {
  return <MaintenanceListScreen />;
}
