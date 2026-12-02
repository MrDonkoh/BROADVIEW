import { redirect } from "next/navigation";
import { getServerSessionUser } from "@/lib/server/auth-guard";
import { listGallery } from "@/lib/server/gallery";
import { LandingPage } from "@/components/landing/LandingPage";

export const dynamic = "force-dynamic";

/**
 * Visitors who are not signed in get the public homepage. Signed-in staff go straight to the dashboard,
 * unless they open the homepage on purpose with /?home=1 (e.g. System Administrators managing the gallery).
 */
export default async function HomePage({ searchParams }: { searchParams: Promise<{ home?: string }> }) {
  const { home } = await searchParams;
  const user = await getServerSessionUser();
  if (user && !home) redirect("/dashboard");
  const photos = listGallery().map((p) => ({ id: p.id, caption: p.caption, src: p.src, seed: p.seed, addedBy: p.addedBy }));
  return <LandingPage photos={photos} isAdmin={user?.role === "SYSTEM_ADMIN"} signedIn={!!user} />;
}
