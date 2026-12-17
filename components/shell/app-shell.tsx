"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  IconBrain,
  IconCalendarEvent,
  IconInbox,
  IconLogout,
  IconUsers,
} from "@tabler/icons-react";
import { apiFetch, checkSession } from "@/components/api";
import { ToastProvider } from "@/components/ui/toast";
import { cn } from "@/components/utils";

const NAV_ITEMS = [
  { href: "/inbox", label: "Inbox", icon: IconInbox },
  { href: "/customers", label: "Customers", icon: IconUsers },
  { href: "/today", label: "Today", icon: IconCalendarEvent },
  { href: "/memory", label: "Memory", icon: IconBrain },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const [authState, setAuthState] = useState<"checking" | "ready">("checking");
  const isLogin = pathname === "/login";

  useEffect(() => {
    if (isLogin) {
      return;
    }
    let cancelled = false;
    checkSession().then((ok) => {
      if (cancelled) return;
      if (!ok) {
        const next = pathname && pathname !== "/" ? `?next=${encodeURIComponent(pathname)}` : "";
        router.replace(`/login${next}`);
      } else {
        setAuthState("ready");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isLogin, pathname, router]);

  async function handleLogout() {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Even if the call fails, leave the app screens.
    }
    router.replace("/login");
    router.refresh();
  }

  if (isLogin) {
    return <ToastProvider>{children}</ToastProvider>;
  }

  if (authState === "checking") {
    return (
      <ToastProvider>
        <main aria-busy="true" className="flex min-h-dvh items-center justify-center">
          <p className="text-body text-ink/70">Opening your khata…</p>
        </main>
      </ToastProvider>
    );
  }

  const logoutButton = (
    <button
      type="button"
      onClick={handleLogout}
      className="inline-flex min-h-11 items-center gap-2 rounded-control px-3 text-label font-medium text-ink transition-colors hover:bg-surface-2 hover:text-primary-ink focus-visible:outline-2 focus-visible:outline-primary"
    >
      <IconLogout aria-hidden="true" className="size-5" stroke={1.8} />
      Log out
    </button>
  );

  return (
    <ToastProvider>
      <div className="flex min-h-dvh">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-control focus:bg-surface focus:px-4 focus:py-2 focus:text-label focus:font-medium focus:text-primary-ink focus:shadow-card"
        >
          Skip to content
        </a>

        {/* Desktop left rail */}
        <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-line bg-surface px-5 py-6 md:flex">
          <p className="font-display text-title font-semibold tracking-tight text-ink">
            ParaKhata
          </p>
          <p className="mt-1 text-caption text-ink/70">Your shop khata</p>
          <nav aria-label="Main" className="mt-8 flex flex-col gap-1">
            {NAV_ITEMS.map((item) => {
              const active = pathname === item.href || pathname?.startsWith(`${item.href}/`);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-11 items-center gap-3 rounded-control px-3 text-label font-medium transition-colors",
                    active
                      ? "bg-surface-2 text-primary-ink"
                      : "text-ink hover:bg-surface-2 hover:text-primary-ink",
                  )}
                >
                  <Icon aria-hidden="true" className="size-5" stroke={1.8} />
                  {item.label}
                </Link>
              );
            })}
          </nav>
          <div className="mt-auto">{logoutButton}</div>
        </aside>

        <div className="min-w-0 flex-1">
          {/* Mobile top bar */}
          <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-line bg-bg/95 px-4 backdrop-blur md:hidden">
            <p className="font-display text-heading font-semibold text-ink">ParaKhata</p>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Log out"
              className="inline-flex size-11 items-center justify-center rounded-control text-ink transition-colors hover:bg-surface-2 hover:text-primary-ink"
            >
              <IconLogout aria-hidden="true" className="size-5" stroke={1.8} />
            </button>
          </header>

          <motion.main
            id="main"
            key={pathname}
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.22, ease: "easeOut" }}
            className="mx-auto w-full max-w-6xl px-4 pb-28 pt-5 md:p-8 md:pb-10"
          >
            {children}
          </motion.main>

          {/* Mobile bottom tab bar */}
          <nav
            aria-label="Main"
            className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
          >
            <div className="grid grid-cols-4">
              {NAV_ITEMS.map((item) => {
                const active = pathname === item.href || pathname?.startsWith(`${item.href}/`);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex min-h-14 flex-col items-center justify-center gap-1 text-caption font-medium transition-colors",
                      active ? "bg-surface-2 text-primary-ink" : "text-ink hover:text-primary-ink",
                    )}
                  >
                    <Icon aria-hidden="true" className="size-5" stroke={1.8} />
                    {item.label}
                  </Link>
                );
              })}
            </div>
          </nav>
        </div>
      </div>
    </ToastProvider>
  );
}
