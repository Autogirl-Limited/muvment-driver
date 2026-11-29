"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Car, Home, MessageCircle, Settings, Wallet } from "lucide-react";
import { useSupportUnread } from "@/lib/support/supportChat";
import { SUPPORT_CHAT_ENABLED } from "@/lib/support/supportFlags";

const LEFT = [
  { href: "/home", label: "Home", icon: Home },
  { href: "/trips", label: "Trips", icon: Car },
] as const;
const RIGHT = [
  { href: "/payments", label: "Payments", icon: Wallet },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

type Tab = (typeof LEFT)[number] | (typeof RIGHT)[number];

const TabLink = ({ tab, pathname }: { tab: Tab; pathname: string }) => {
  const { href, label, icon: Icon } = tab;
  const isActive = pathname === href || pathname.startsWith(`${href}/`);
  return (
    <li className="flex-1">
      <Link
        href={href}
        aria-current={isActive ? "page" : undefined}
        className={`pressable-soft flex h-full flex-col items-center justify-center gap-1 transition-colors ${
          isActive ? "text-accent" : "text-text-4"
        }`}
      >
        <Icon
          size={24}
          strokeWidth={isActive ? 2.4 : 2}
          style={{
            transform: isActive ? "scale(1.06) translateY(-1px)" : "scale(1)",
            transition: "transform var(--dur) var(--ease-spring-bounce)",
          }}
        />
        <span className="text-[11px] font-medium">{label}</span>
      </Link>
    </li>
  );
};

/** Translucent iOS tab bar. Content scrolls underneath it. The raised button in the middle opens the help chat. */
export const TabBar = () => {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Main"
      className="glass fixed inset-x-0 bottom-0 z-40 border-t"
      style={{ paddingBottom: "var(--safe-bottom)" }}
    >
      <ul className="mx-auto flex max-w-lg items-stretch" style={{ height: "var(--tab-bar-height)" }}>
        {LEFT.map((tab) => (
          <TabLink key={tab.href} tab={tab} pathname={pathname} />
        ))}
        {SUPPORT_CHAT_ENABLED && <HelpTab />}
        {RIGHT.map((tab) => (
          <TabLink key={tab.href} tab={tab} pathname={pathname} />
        ))}
      </ul>
    </nav>
  );
};

/** The raised Help button in the middle of the tab bar (only while support chat is switched on). */
const HelpTab = () => {
  const { data: unread = 0 } = useSupportUnread();
  return (
        <li className="flex flex-1 justify-center">
          <Link
            href="/messages"
            aria-label={unread > 0 ? `Help chat, ${unread} new` : "Help chat"}
            className="pressable relative -mt-5 flex flex-col items-center gap-0.5"
          >
            <span className="relative flex h-14 w-14 items-center justify-center rounded-full bg-accent text-white shadow-[0_8px_20px_-6px_rgba(6,115,255,0.6)] ring-4 ring-bg">
              <MessageCircle size={27} strokeWidth={2.2} />
              {unread > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-[20px] min-w-[20px] items-center justify-center rounded-full bg-danger px-1 text-[11px] font-bold text-white ring-2 ring-bg">
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </span>
            <span className="text-[11px] font-semibold text-accent">Help</span>
          </Link>
        </li>
  );
};
