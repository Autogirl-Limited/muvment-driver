"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  Bell,
  CalendarDays,
  ChevronRight,
  ClipboardList,
  Download,
  FileText,
  Landmark,
  Lock,
  LogOut,
  MapPin,
  Monitor,
  Moon,
  Shield,
  Smartphone,
  Sun,
  Wrench,
} from "lucide-react";

import { SUPPORT_CHAT_ENABLED } from "@/lib/support/supportFlags";
import { DashboardHeader } from "@/components/layout/DashboardHeader";
import { AlertDialog } from "@/components/ui/Dialog";
import { ListGroup, ListRow } from "@/components/ui/ListRow";
import { Screen } from "@/components/ui/Screen";
import { Toggle } from "@/components/ui/Toggle";
import { getApiErrorMessage } from "@/lib/api/errors";
import {
  useDriverNotificationSettings,
  useToggleDriverNotificationSettings,
} from "@/lib/api/hooks/useDriverSettings";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { useCurrentUser } from "@/lib/api/hooks/useUsers";
import { getUserDisplayName } from "@/lib/utils/userProfile";
import { useBankAccount } from "@/lib/api/hooks/useBankAccount";
import { clearOfflineCache } from "@/lib/offline/queryPersistence";
import { ensurePushSubscription, removePushSubscription } from "@/lib/push/webPush";
import { endSupportAccessOnServer, isSupportAccessActive, setSupportAccessUntil } from "@/lib/support/supportAccess";
import { useInstallPrompt } from "@/providers/InstallPromptProvider";
import { useTheme, type ThemePreference } from "@/providers/ThemeProvider";
import { useToast } from "@/providers/ToastProvider";


const THEME_OPTIONS: Array<{ icon: typeof Sun; label: string; value: ThemePreference }> = [
  { icon: Smartphone, label: "System", value: "system" },
  { icon: Sun, label: "Light", value: "light" },
  { icon: Moon, label: "Dark", value: "dark" },
];

type PermissionStatus = "granted" | "denied" | "prompt" | "unsupported" | "unknown";

const queryGeolocationPermission = async (): Promise<PermissionStatus> => {
  if (!("geolocation" in navigator)) {
    return "unsupported";
  }
  if (!("permissions" in navigator)) {
    return "unknown";
  }

  try {
    const result = await navigator.permissions.query({ name: "geolocation" });
    return result.state as PermissionStatus;
  } catch {
    return "unknown";
  }
};

const getNotificationPermission = (): PermissionStatus => {
  if (typeof Notification === "undefined") {
    return "unsupported";
  }

  return Notification.permission === "default" ? "prompt" : (Notification.permission as PermissionStatus);
};

const ThemeSelector = () => {
  const { themePreference, setThemePreference } = useTheme();
  const activeIndex = THEME_OPTIONS.findIndex((option) => option.value === themePreference);

  return (
    <div className="px-4 py-3">
      <div className="mb-3 flex items-center gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-surface-alt text-text-2">
          <Monitor size={18} />
        </span>
        <div>
          <p className="text-body font-medium text-text">Appearance</p>
          <p className="text-footnote text-text-3">
            {THEME_OPTIONS.find((option) => option.value === themePreference)?.label ?? "System"}
          </p>
        </div>
      </div>

      {/* Segmented control with a sliding thumb */}
      <div className="relative grid grid-cols-3 rounded-xl bg-fill p-1" role="radiogroup" aria-label="Appearance">
        <span
          aria-hidden="true"
          className="absolute top-1 bottom-1 w-[calc((100%-8px)/3)] rounded-[9px] bg-bg-elevated shadow-float"
          style={{
            transform: `translateX(calc(${activeIndex} * 100%))`,
            left: 4,
            transition: "transform var(--dur) var(--ease-spring)",
          }}
        />
        {THEME_OPTIONS.map(({ icon: Icon, label, value }) => {
          const isSelected = value === themePreference;

          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => setThemePreference(value)}
              className={`relative z-10 flex h-9 items-center justify-center gap-1.5 text-[13px] font-medium transition-colors ${
                isSelected ? "text-text" : "text-text-3"
              }`}
            >
              <Icon size={15} />
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
};

/** The driver at the top of Settings: opens their profile. */
const ProfileCard = () => {
  const router = useRouter();
  const userQuery = useCurrentUser();
  const user = userQuery.data?.data;
  const name = user ? getUserDisplayName(user) : "Your Profile";
  const detail = [user?.driverIdentifier ? `Driver ID ${user.driverIdentifier}` : undefined, user?.email]
    .filter(Boolean)
    .join(" · ");

  return (
    <button
      type="button"
      onClick={() => router.push("/profile")}
      aria-label={`${name}. ${detail}. Opens your profile`}
      className="card pressable flex w-full items-center gap-3.5 p-3.5 text-left"
    >
      <UserAvatar user={user} size={62} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[21px] font-semibold text-text">{name}</span>
        <span className="mt-0.5 line-clamp-2 block text-[13.5px] leading-[18px] text-text-3">
          {detail || "Personal details and vehicle"}
        </span>
      </span>
      <ChevronRight size={18} className="shrink-0 text-text-4" />
    </button>
  );
};

export default function SettingsPage() {
  const router = useRouter();
  const toast = useToast();
  const queryClient = useQueryClient();
  const notificationSettingsQuery = useDriverNotificationSettings();
  const toggleDriverNotificationSettings = useToggleDriverNotificationSettings();
  const installPrompt = useInstallPrompt();
  const bankAccountQuery = useBankAccount();
  const currentBankAccount = bankAccountQuery.data?.data.current;
  const [locationPermission, setLocationPermission] = useState<PermissionStatus>("unknown");
  const [isLocationLoading, setLocationLoading] = useState(false);
  const [pushPermission, setPushPermission] = useState<PermissionStatus>("unknown");
  const [isSignOutModalVisible, setSignOutModalVisible] = useState(false);
  const [isSigningOut, setSigningOut] = useState(false);

  const backendPushNotifications = notificationSettingsQuery.data?.data.sendNotification;
  const pushNotifications = backendPushNotifications ?? false;
  const isPushToggleDisabled =
    notificationSettingsQuery.isLoading ||
    toggleDriverNotificationSettings.isPending ||
    !notificationSettingsQuery.data;
  const notificationErrorMessage = getApiErrorMessage(notificationSettingsQuery.error);
  const pushDescription = notificationSettingsQuery.isError
    ? (notificationErrorMessage ?? "Unable to load notification preference")
    : pushNotifications && pushPermission === "denied"
      ? "Allow notifications for this site in your browser settings"
      : pushNotifications
        ? "Trip alerts are enabled"
        : "Trip alerts are off";
  const locationEnabled = locationPermission === "granted";

  useEffect(() => {
    void queryGeolocationPermission().then(setLocationPermission);
    setPushPermission(getNotificationPermission());

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void queryGeolocationPermission().then(setLocationPermission);
        setPushPermission(getNotificationPermission());
      }
    };

    document.addEventListener("visibilitychange", onVisibility);

    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const handleLocationChange = async (nextValue: boolean) => {
    if (!nextValue) {
      toast.info("Manage location in Settings", "Location permission can only be turned off from your browser settings.");
      return;
    }

    setLocationLoading(true);
    navigator.geolocation.getCurrentPosition(
      () => {
        setLocationPermission("granted");
        setLocationLoading(false);
        toast.success("Location enabled");
      },
      (error) => {
        setLocationLoading(false);
        setLocationPermission(error.code === error.PERMISSION_DENIED ? "denied" : "prompt");
        toast.error(
          "Location permission required",
          error.code === error.PERMISSION_DENIED
            ? "Turn on location access for this site in your browser settings."
            : "Please allow location access to use navigation.",
        );
      },
      { enableHighAccuracy: false, timeout: 15000 },
    );
  };

  const handlePushNotificationsChange = async (nextValue: boolean) => {
    if (isPushToggleDisabled) {
      return;
    }

    try {
      if (nextValue && typeof Notification !== "undefined" && Notification.permission === "default") {
        const permission = await Notification.requestPermission();
        setPushPermission(permission === "default" ? "prompt" : (permission as PermissionStatus));
      }

      if (!nextValue && backendPushNotifications === false) {
        return;
      }

      const response = await toggleDriverNotificationSettings.mutateAsync();

      // Keep this phone's Web Push subscription in step with the preference.
      if (response.data.sendNotification) {
        void ensurePushSubscription().catch(() => undefined);
      } else {
        void removePushSubscription();
      }

      toast.success(response.data.sendNotification ? "Push notifications enabled" : "Push notifications disabled");
    } catch (error) {
      toast.error("Unable to update notifications", getApiErrorMessage(error) ?? "Please try again.");
    }
  };

  const confirmSignOut = async () => {
    setSigningOut(true);

    try {
      if (isSupportAccessActive()) {
        // An admin in support access: end it on the server so the link's token stops working now.
        await endSupportAccessOnServer();
        setSupportAccessUntil(null);
      } else {
        // Stop pushes to this phone before the session goes away.
        // Best-effort: with no signal the backend drops dead endpoints itself.
        await removePushSubscription().catch(() => undefined);
      }
      await clearOfflineCache(queryClient);
      await signOut({ redirect: false });
      toast.success("Signed out successfully");
      router.replace("/login");
      router.refresh();
    } catch {
      toast.error("Sign out failed", "Please try again.");
    } finally {
      setSigningOut(false);
      setSignOutModalVisible(false);
    }
  };

  return (
    <Screen withTabBar>
      <DashboardHeader title="Settings" />

      <div className="space-y-6 px-5 pt-1">
        <ProfileCard />

        {installPrompt.isEligible && (
          <ListGroup>
            <ListRow
              icon={<Download size={18} />}
              iconTone="accent"
              title="Install app on this phone"
              description={
                installPrompt.environment.platform === "ios"
                  ? "Add Muvment Driver to your Home Screen"
                  : "Get the full-screen app with one tap"
              }
              onClick={installPrompt.open}
            />
          </ListGroup>
        )}

        <ListGroup header="Preferences">
          <ThemeSelector />
          <ListRow
            icon={<Bell size={18} />}
            title="Push Notifications"
            description={pushDescription}
            chevron={false}
            trailing={
              <Toggle
                checked={pushNotifications}
                disabled={isPushToggleDisabled}
                onChange={(value) => void handlePushNotificationsChange(value)}
                label="Push notifications"
              />
            }
          />
          <ListRow
            icon={<MapPin size={18} />}
            title="Location Services"
            description={locationEnabled ? "Location access is enabled" : "Required for navigation"}
            chevron={false}
            trailing={
              <Toggle
                checked={locationEnabled}
                disabled={isLocationLoading || locationPermission === "unsupported"}
                onChange={(value) => void handleLocationChange(value)}
                label="Location services"
              />
            }
          />
        </ListGroup>

        <ListGroup header="Payments">
          <ListRow
            icon={<Landmark size={18} />}
            iconTone={currentBankAccount || bankAccountQuery.isLoading ? "accent" : "warning"}
            title="Payment account"
            description={
              currentBankAccount
                ? `${currentBankAccount.bankName} · ${currentBankAccount.accountNumberMasked}`
                : bankAccountQuery.isLoading
                  ? "Loading..."
                  : "Add the bank account your payments go to"
            }
            onClick={() => router.push("/payment-account")}
          />
        </ListGroup>

        <ListGroup header="Account">
          <ListRow
            icon={<Lock size={18} />}
            title="Change Password"
            description="Update your account password"
            onClick={() => router.push("/change-password")}
          />
        </ListGroup>

        <ListGroup header="Work">
          <ListRow
            icon={<CalendarDays size={18} />}
            title="My Schedule"
            description="Your shifts and days off"
            onClick={() => router.push("/my-schedule")}
          />
          <ListRow
            icon={<ArrowLeftRight size={18} />}
            title="Handovers"
            description="Trips handed to you or by you"
            onClick={() => router.push("/handover")}
          />
          <ListRow
            icon={<ClipboardList size={18} />}
            title="Checklist History"
            description="Resume or review a pilot report"
            onClick={() => router.push("/checklist-history")}
          />
          <ListRow
            icon={<AlertTriangle size={18} />}
            iconTone="warning"
            title="Report an Incident"
            description="Send a trip incident with photos"
            onClick={() => router.push("/incident-report/intro")}
          />
          <ListRow
            icon={<FileText size={18} />}
            title="Incident Reports"
            description="Reports you've sent"
            onClick={() => router.push("/incident-reports")}
          />
        </ListGroup>

        <ListGroup header="Support">
          <ListRow
            icon={<Wrench size={18} />}
            title="Car maintenance"
            description="Ask for car repair and see updates"
            onClick={() => router.push("/maintenance")}
          />
          {SUPPORT_CHAT_ENABLED && (
            <ListRow
              icon={<AlertCircle size={18} />}
              title="Chat with Support"
              description="Send a message, photo or voice note"
              onClick={() => router.push("/messages")}
            />
          )}
          <ListRow
            icon={<Shield size={18} />}
            title="Privacy Policy"
            description="Review how your information is handled"
            onClick={() => router.push("/privacy-policy")}
          />
          <ListRow
            icon={<FileText size={18} />}
            title="Employee Terms of Use"
            description="Read driver app terms and conditions"
            onClick={() => router.push("/terms-of-use")}
          />
        </ListGroup>

        <ListGroup>
          <ListRow
            icon={<LogOut size={18} />}
            iconTone="danger"
            title="Sign Out"
            titleTone="danger"
            onClick={() => setSignOutModalVisible(true)}
          />
        </ListGroup>

        <p className="text-footnote pb-2 text-center text-text-4">
          Muvment Driver{process.env.NEXT_PUBLIC_APP_VERSION ? ` · ${process.env.NEXT_PUBLIC_APP_VERSION}` : ""}
        </p>
      </div>

      <AlertDialog
        open={isSignOutModalVisible}
        onClose={() => setSignOutModalVisible(false)}
        onConfirm={() => void confirmSignOut()}
        title="Sign Out"
        message="Are you sure you want to sign out of your account?"
        confirmText="Sign Out"
        confirmVariant="danger"
        confirmLoading={isSigningOut}
      />
    </Screen>
  );
}
