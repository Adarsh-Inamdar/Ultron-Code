"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Bell, LogIn, Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { popSpring } from "@/lib/motion";
import { setState, useUltron } from "@/lib/store";
import { fmtClock } from "@/lib/time";
import type { ApprovalRequest, TaskItem } from "@/lib/types";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { ApprovalCard } from "./ApprovalCard";
import { Background } from "./Background";
import { NAV } from "./nav";
import { QuickNoteButton } from "./QuickNoteButton";
import { Toaster, toast } from "./Toast";
import { UltronCore } from "./UltronCore";

interface AuthStatus {
  configured: boolean;
  signedIn: boolean;
  user: { name?: string | null; email?: string | null; image?: string | null } | null;
}

export function AppShell({ anyLive, children }: { anyLive: boolean; children: React.ReactNode }) {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {});
    }
  }, []);

  // Poll server approvals & in-app task reminders while open
  useEffect(() => {
    const fired = new Set<string>();
    const sync = async () => {
      try {
        const res = await fetch("/api/approvals");
        if (res.ok) {
          const j = (await res.json()) as { approvals?: ApprovalRequest[] };
          if (Array.isArray(j.approvals)) {
            setState((s) => ({ ...s, approvals: j.approvals! }));
          }
        }
      } catch {
        /* ignore */
      }
      try {
        const tres = await fetch("/api/tasks");
        if (tres.ok) {
          const tj = (await tres.json()) as { tasks?: TaskItem[] };
          const now = Date.now();
          for (const t of tj.tasks ?? []) {
            if (!t.done && t.remindAt && !t.remindedAt && !fired.has(t.id)) {
              const ms = new Date(t.remindAt).getTime();
              if (ms <= now && now - ms < 10 * 60_000) {
                fired.add(t.id);
                toast(`⏰ Reminder: ${t.title}`, "info", 6000);
              }
            }
          }
        }
      } catch {
        /* ignore */
      }
    };
    void sync();
    const id = window.setInterval(sync, 45_000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <>
      <Background />
      <Rail />
      <div className="min-h-dvh md:pl-[84px]">
        <TopBar anyLive={anyLive} />
        <main className="relative mx-auto w-full max-w-[1400px] px-4 pb-32 pt-2 sm:px-6 md:pb-12 lg:px-8">
          <RouteStreak />
          {children}
        </main>
      </div>
      <QuickNoteButton />
      <BottomTabs />
      <Toaster />
    </>
  );
}

/* ───────────── Desktop icon rail ───────────── */
function Rail() {
  const path = usePathname();
  return (
    <nav
      aria-label="Main"
      className="glass fixed inset-y-3 left-3 z-40 hidden w-[64px] flex-col items-center gap-1 overflow-y-auto scrollbar-none rounded-[22px]! py-3 md:flex"
    >
      <Link href="/core" aria-label="Ultron core" className="mb-2 shrink-0">
        <UltronCore size={40} />
      </Link>
      {NAV.map(({ href, label, icon: Icon }) => {
        const active = path.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-label={label}
            aria-current={active ? "page" : undefined}
            className={cn(
              "group relative grid size-10 shrink-0 place-items-center rounded-2xl text-mist transition-colors hover:bg-white/8 hover:text-white",
              active && "bg-ember/15 text-ember hover:bg-ember/20 hover:text-ember",
            )}
          >
            {active && <motion.span layoutId="rail-active" className="absolute -left-[12px] h-6 w-1 rounded-r-full bg-ember shadow-[0_0_12px_#FF7A1A]" />}
            <Icon className="size-[19px]" />
            <span className="hud-label pointer-events-none fixed left-20 z-50 whitespace-nowrap rounded-md bg-ink px-2 py-1 text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
              {label}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}

/* ───────────── Top bar ───────────── */
function IstClock() {
  const now = useNow(1000);
  return <span className="tabular-nums">{now ? fmtClock(new Date(now)) : "--:--:--"}</span>;
}

function TopBar({ anyLive }: { anyLive: boolean }) {
  const paused = useUltron((s) => s.settings.paused);
  const [auth, setAuth] = useState<AuthStatus | null>(null);

  useEffect(() => {
    fetch("/api/auth/status")
      .then((r) => r.json())
      .then((d: AuthStatus) => setAuth(d))
      .catch(() => {});
  }, []);

  return (
    <header className="sticky top-0 z-30 mx-auto flex w-full max-w-[1400px] items-center gap-3 px-4 py-3 sm:px-6 lg:px-8">
      <Link href="/core" className="font-display text-xl uppercase tracking-[-0.02em] text-signature sm:text-2xl">
        Ultron
      </Link>
      <span
        className={cn(
          "hud-label flex items-center gap-1.5 rounded-full border px-2.5 py-1",
          paused ? "border-danger/50 text-danger" : anyLive ? "border-ok/40 text-ok" : "border-ember/40 text-ember-soft",
        )}
      >
        <span className={cn("size-1.5 rounded-full", paused ? "bg-danger" : anyLive ? "live-dot size-1.5!" : "bg-ember")} />
        {paused ? "Paused" : anyLive ? "Online" : "Demo mode"}
      </span>
      <div className="ml-auto flex items-center gap-2 sm:gap-3">
        <span className="hud-label hidden text-mist sm:inline">
          IST · <IstClock />
        </span>
        {auth?.configured && !auth.signedIn && (
          <button
            type="button"
            onClick={() => window.location.assign("/api/auth/google-scopes?redirectTo=/core")}
            className="glass flex items-center gap-1.5 rounded-full! px-3 py-1.5 font-heading text-xs font-bold text-white transition hover:border-ember/60!"
          >
            <LogIn className="size-3.5 text-ember" /> Sign in
          </button>
        )}
        {auth?.signedIn && auth.user?.image && (
          <Link href="/settings" title={auth.user.email || "Account"}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={auth.user.image}
              alt={auth.user.name || "User"}
              className="size-9 rounded-full border border-white/20 object-cover"
            />
          </Link>
        )}
        <ApprovalsBell />
      </div>
    </header>
  );
}

function ApprovalsBell() {
  const approvals = useUltron((s) => s.approvals);
  const pending = approvals.filter((a) => a.status === "pending");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label={`Approvals (${pending.length} pending)`}
        aria-expanded={open}
        className="glass relative grid size-10 place-items-center rounded-full! text-white transition hover:border-ember/50!"
      >
        <Bell className="size-[18px]" />
        {pending.length > 0 && (
          <motion.span
            key={pending.length}
            initial={{ scale: 0.5 }}
            animate={{ scale: 1, transition: popSpring }}
            className="absolute -right-1 -top-1 grid min-w-5 place-items-center rounded-full bg-ember px-1 font-mono text-[10px] font-bold text-ink shadow-[0_0_12px_#FF7A1A]"
          >
            {pending.length}
          </motion.span>
        )}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1, transition: popSpring }}
            exit={{ opacity: 0, y: -6, scale: 0.97 }}
            className="glass absolute right-0 top-12 z-50 w-[min(92vw,400px)] origin-top-right bg-[rgba(10,14,26,.94)]! p-3"
          >
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="hud-label text-mist">Approvals · {pending.length} pending</span>
              <button onClick={() => setOpen(false)} aria-label="Close" className="text-mist hover:text-white">
                <X className="size-4" />
              </button>
            </div>
            <div className="flex max-h-[65vh] flex-col gap-2 overflow-y-auto pr-1">
              {approvals.length === 0 && <p className="px-1 py-6 text-center text-sm text-mist">Nothing waiting on you.</p>}
              {[...pending, ...approvals.filter((a) => a.status !== "pending").slice(0, 5)].map((a) => (
                <ApprovalCard key={a.id} approval={a} />
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ───────────── Route change light streak ───────────── */
function RouteStreak() {
  const path = usePathname();
  return (
    <AnimatePresence>
      <motion.div
        key={path}
        aria-hidden
        initial={{ x: "-130%", opacity: 0 }}
        animate={{ x: "130%", opacity: [0, 1, 1, 0], transition: { duration: 0.75, ease: [0.4, 0, 0.2, 1] } }}
        className="pointer-events-none fixed inset-y-0 left-0 z-[60] w-full"
      >
        <div className="absolute inset-y-[-20%] left-1/2 w-24 -translate-x-1/2 rotate-[18deg] bg-[linear-gradient(90deg,transparent,rgba(255,122,26,.35),rgba(60,200,255,.35),transparent)] blur-md" />
      </motion.div>
    </AnimatePresence>
  );
}

/* ───────────── Mobile bottom tabs (Core, Notes, Tasks, YouTube + More) ───────────── */
function MobileTab({ item, active }: { item: (typeof NAV)[number]; active: boolean }) {
  return (
    <Link href={item.href} className={cn("flex flex-1 flex-col items-center gap-1 py-2 text-mist", active && "text-ember")}>
      <item.icon className="size-5" />
      <span className="font-mono text-[9px] uppercase tracking-[1.5px]">{item.label}</span>
    </Link>
  );
}

function BottomTabs() {
  const path = usePathname();
  const [more, setMore] = useState(false);
  // NAV indices: 0 Core, 1 Notes, 2 Tasks, 3 YouTube, 4 Meetings, 5 Mail, 6 Docs, 7 Calls, 8 Stocks, 9 Rules, 10 Memory, 11 Settings
  const left = [NAV[1], NAV[2]]; // Notes, Tasks
  const right = [NAV[3]]; // YouTube
  const extra = [NAV[4], NAV[5], NAV[6], NAV[7], NAV[8], NAV[9], NAV[10], NAV[11]];

  return (
    <>
      <AnimatePresence>
        {more && (
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0, transition: popSpring }}
            exit={{ opacity: 0, y: 20 }}
            className="glass fixed inset-x-3 bottom-[92px] z-50 grid grid-cols-4 gap-1 bg-[rgba(10,14,26,.95)]! p-2 md:hidden"
          >
            {extra.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMore(false)}
                className={cn("flex flex-col items-center gap-1.5 rounded-2xl py-3 text-mist", path.startsWith(item.href) && "bg-ember/15 text-ember")}
              >
                <item.icon className="size-5" />
                <span className="font-mono text-[9px] uppercase tracking-[1.5px]">{item.label}</span>
              </Link>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
      <nav
        aria-label="Main"
        className="glass fixed inset-x-3 bottom-3 z-50 flex items-center rounded-[26px]! bg-[rgba(10,14,26,.9)]! px-1 pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {left.map((i) => (
          <MobileTab key={i.href} item={i} active={path.startsWith(i.href)} />
        ))}
        <Link href="/core" aria-label="Ultron core" className="-mt-8 flex flex-1 justify-center" onClick={() => setMore(false)}>
          <span className="grid size-[68px] place-items-center rounded-full border border-white/15 bg-[#0A0F1E] shadow-[0_0_30px_rgba(46,107,255,.45)]">
            <UltronCore size={62} />
          </span>
        </Link>
        {right.map((i) => (
          <MobileTab key={i.href} item={i} active={path.startsWith(i.href)} />
        ))}
        <button onClick={() => setMore((m) => !m)} aria-expanded={more} className={cn("flex flex-1 flex-col items-center gap-1 py-2 text-mist", more && "text-ember")}>
          <Menu className="size-5" />
          <span className="font-mono text-[9px] uppercase tracking-[1.5px]">More</span>
        </button>
      </nav>
    </>
  );
}
