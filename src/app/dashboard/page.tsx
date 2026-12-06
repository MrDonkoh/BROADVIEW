import { redirect } from "next/navigation";
import { getServerSessionUser } from "@/lib/server/auth-guard";
import { getScopedOperationalSnapshot } from "@/lib/server/db";
import { GrimsPortalShell } from "@/components/portal/GrimsPortalShell";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await getServerSessionUser();
  if (!user) {
    redirect("/login");
  }

  if (user.mustChangePassword && !user.isImpersonating) {
    redirect("/login");
  }

  const snapshot = getScopedOperationalSnapshot(user, null);

  return (
    <GrimsPortalShell initialUser={user} initialSnapshot={snapshot as any} />
  );
}
