export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";

/**
 * Caddy's on_demand_tls "ask" endpoint: called once per never-seen hostname,
 * before Caddy requests a cert for it, with ?domain=<sni-hostname>. A non-200
 * response tells Caddy to refuse the cert. Scoped to this app's own tenant
 * subdomain space so Caddy can't be tricked into minting certs for arbitrary
 * hostnames just because they happen to point at this server's IP.
 */
export async function GET(req: NextRequest) {
  const domain = req.nextUrl.searchParams.get("domain") ?? "";
  const rootDomain = process.env.ROOT_DOMAIN ?? "";
  const allowed =
    rootDomain.length > 0 &&
    (domain === rootDomain ||
      domain === `www.${rootDomain}` ||
      domain === `admin.${rootDomain}` ||
      domain.endsWith(`.${rootDomain}`));
  return new NextResponse(allowed ? "ok" : "forbidden", { status: allowed ? 200 : 403 });
}
