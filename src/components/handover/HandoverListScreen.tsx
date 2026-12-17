"use client";

import { BackButton } from "@/components/ui/BackButton";
import { EmptyState } from "@/components/ui/EmptyState";
import { NavBar, Screen } from "@/components/ui/Screen";
import { getApiErrorMessage } from "@/lib/api/errors";
import { useHandovers, useMyHandoverSide } from "@/lib/api/hooks/useHandovers";

import { HandoverCard } from "./HandoverBits";

export const HandoverListScreen = () => {
  const query = useHandovers();
  const sideOf = useMyHandoverSide();
  const handovers = query.data ?? [];

  return (
    <Screen>
      <NavBar left={<BackButton href="/home" />} largeTitle="Handovers" />
      {handovers.length > 0 ? (
        <div className="space-y-3 px-5 pb-10">
          {handovers.map((handover) => (
            <HandoverCard key={handover.id} handover={handover} side={sideOf(handover)} />
          ))}
        </div>
      ) : (
        <EmptyState
          loading={query.isLoading}
          title={query.isLoading ? "Loading handovers" : query.isError ? "Unable to load handovers" : "No handovers"}
          description={
            query.isError
              ? (getApiErrorMessage(query.error) ?? "Please check your connection and try again.")
              : "Trips handed to you, or by you, show here."
          }
        />
      )}
    </Screen>
  );
};
