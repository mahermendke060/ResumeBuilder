import Link from "next/link";
import { redirect } from "next/navigation";
import {
  LayoutDashboard,
  FileText,
  Briefcase,
  ClipboardList,
  Settings,
  Sparkles,
  Wand2,
} from "lucide-react";
import { getCurrentSession } from "@/lib/auth/session";
import { signOut } from "@/lib/auth/auth";
import { APP_NAME } from "@/lib/utils/constants";
import { cn } from "@/lib/utils/cn";

const NAV_ITEMS = [
  { href: "/dashboard",     label: "Dashboard",    icon: LayoutDashboard },
  { href: "/resume",        label: "Resume",       icon: FileText },
  { href: "/auto-tailor",   label: "Auto-Tailor",   icon: Wand2 },
  { href: "/jobs/new",      label: "Add Job",      icon: Briefcase },
  { href: "/applications",  label: "Applications", icon: ClipboardList },
  { href: "/settings",      label: "Settings",     icon: Settings },
] as const;

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getCurrentSession();
  if (!session?.user?.id) {
    redirect("/login?callbackUrl=/dashboard");
  }

  const displayName = session.user.name?.trim() || session.user.email || "Account";
  const initials = getInitials(displayName);

  return (
    <div className="grid min-h-screen grid-cols-1 lg:grid-cols-[240px_1fr]">
      {/* ─── Sidebar ─────────────────────────────────────────── */}
      <aside className="hidden border-r bg-secondary/30 lg:flex lg:flex-col">
        <Link
          href="/dashboard"
          className="flex h-16 items-center gap-2 border-b px-6 text-sm font-semibold"
        >
          <Sparkles className="h-4 w-4 text-primary" />
          {APP_NAME}
        </Link>
        <nav className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className={cn(
                "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium",
                "text-muted-foreground hover:bg-secondary hover:text-foreground",
              )}
            >
              <Icon className="h-4 w-4" />
              {label}
            </Link>
          ))}
        </nav>
        <div className="border-t p-3 text-xs text-muted-foreground">
          Local-first · Ollama on your machine
        </div>
      </aside>

      {/* ─── Main column ─────────────────────────────────────── */}
      <div className="flex min-h-screen flex-col">
        {/* Top bar */}
        <header className="sticky top-0 z-10 flex h-16 items-center justify-between border-b bg-background/80 px-4 backdrop-blur lg:px-6">
          <Link href="/dashboard" className="flex items-center gap-2 text-sm font-semibold lg:hidden">
            <Sparkles className="h-4 w-4 text-primary" />
            {APP_NAME}
          </Link>
          <div className="hidden lg:block" />

          <div className="flex items-center gap-3">
            <div className="hidden items-center gap-2 text-sm md:flex">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                {initials}
              </span>
              <span className="text-muted-foreground">{displayName}</span>
            </div>

            <form
              action={async () => {
                "use server";
                await signOut({ redirectTo: "/login" });
              }}
            >
              <button
                type="submit"
                className="rounded-md border bg-background px-3 py-1.5 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
              >
                Sign out
              </button>
            </form>
          </div>
        </header>

        {/* Mobile nav */}
        <nav className="flex gap-1 overflow-x-auto border-b bg-secondary/30 px-2 py-2 lg:hidden">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </Link>
          ))}
        </nav>

        <main className="flex-1 p-4 lg:p-8">{children}</main>
      </div>
    </div>
  );
}

function getInitials(name: string): string {
  const parts = name.trim().split(/[\s@.]+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
}
