import { useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router";
import {
  ClipboardCheck,
  FolderKanban,
  KeyRound,
  LogOut,
  Menu,
  Shield,
  Users,
  X,
} from "lucide-react";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { TopBarSlot } from "@/components/shared/TopBarTitle";
import { useAuthActions, type CurrentUser } from "@/features/auth/api";
import { useReviews } from "@/features/drawings/api";
import { useProjects } from "@/features/projects/api";
import { atLeast } from "@/lib/domain";

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

const navItem = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-3 rounded-sm px-3 py-2.5 text-sm font-semibold transition-colors ${
    isActive
      ? "bg-primary text-primary-foreground"
      : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-accent-foreground"
  }`;

function Sidebar({ user, onNavigate }: { user: CurrentUser; onNavigate: () => void }) {
  const projects = useProjects();
  // Only approvers and controllers review
  const reviewer = user.isAdmin || projects.data?.some((p) => atLeast(p.role, "approver"));
  const reviews = useReviews(Boolean(reviewer));
  const count = reviewer ? (reviews.data?.length ?? 0) : 0;
  return (
    <nav className="flex-1 space-y-1 px-3 py-4" onClick={onNavigate}>
      <NavLink to="/projects" className={navItem}>
        <FolderKanban className="h-4 w-4" /> Projects
      </NavLink>
      {reviewer && (
        <NavLink to="/reviews" className={navItem}>
          <ClipboardCheck className="h-4 w-4" /> My reviews
          {count > 0 && (
            <span className="ml-auto rounded-full bg-warning px-2 text-xs font-bold text-warning-foreground">
              {count}
            </span>
          )}
        </NavLink>
      )}
      {user.isAdmin && (
        <>
          <p className="px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wide text-sidebar-foreground/50">
            Admin
          </p>
          <NavLink to="/admin/users" className={navItem}>
            <Users className="h-4 w-4" /> Users
          </NavLink>
          <NavLink to="/admin/parties" className={navItem}>
            <Shield className="h-4 w-4" /> Parties
          </NavLink>
        </>
      )}
    </nav>
  );
}

// Sidebar on desktop; on phones a sheet opened from the menu button
export function AppShell({ user, children }: { user: CurrentUser; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { logout } = useAuthActions();
  const [titleSlot, setTitleSlot] = useState<HTMLElement | null>(null);

  async function signOut() {
    await logout();
    navigate("/login", { replace: true });
  }

  const userMenu = (
    <details className="relative">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-full p-1 hover:bg-accent [&::-webkit-details-marker]:hidden">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
          {initials(user.name)}
        </span>
        <span className="hidden max-w-40 truncate text-sm font-semibold sm:inline">
          {user.name}
        </span>
      </summary>
      <div className="absolute right-0 z-30 mt-2 w-56 rounded-md border border-border bg-card p-1 shadow-lg">
        <p className="truncate px-3 py-2 text-xs text-muted-foreground">{user.email}</p>
        <Link
          to="/account/password"
          className="flex items-center gap-2 rounded-sm px-3 py-2 text-sm hover:bg-accent"
        >
          <KeyRound className="h-4 w-4" /> Change password
        </Link>
        <button
          onClick={signOut}
          className="flex w-full items-center gap-2 rounded-sm px-3 py-2 text-left text-sm hover:bg-accent"
        >
          <LogOut className="h-4 w-4" /> Sign out
        </button>
      </div>
    </details>
  );

  return (
    <div className="flex min-h-screen bg-background">
      {open && (
        <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setOpen(false)} />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-sidebar-border bg-sidebar transition-transform lg:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between px-5 py-5">
          <Link to="/projects" className="font-display text-lg font-extrabold tracking-tight">
            OTCBC Blueprint Catalog
          </Link>
          <button className="p-2 lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu">
            <X className="h-5 w-5" />
          </button>
        </div>
        <Sidebar user={user} onNavigate={() => setOpen(false)} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col lg:ml-64">
        <div className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-border bg-background/95 px-4 backdrop-blur sm:px-8">
          <button
            className="-ml-2 p-2 lg:hidden"
            onClick={() => setOpen(true)}
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div
            ref={setTitleSlot}
            className="min-w-0 flex-1 truncate text-sm font-semibold text-muted-foreground"
          />
          {userMenu}
        </div>
        <TopBarSlot value={titleSlot}>
          <ErrorBoundary key={pathname}>{children}</ErrorBoundary>
        </TopBarSlot>
      </div>
    </div>
  );
}
