import { NextRequest, NextResponse } from "next/server";

const TENANT_SESSION_COOKIE = "broadview_session_token";
const ADMIN_SESSION_COOKIE = "broadview_admin_session_token";
const TENANT_SLUG_HEADER = "x-broadview-tenant-slug";

const TENANT_PUBLIC_PATHS = ["/login", "/offline", "/manifest.webmanifest", "/sw.js"];
const ADMIN_PUBLIC_PATHS = ["/admin-panel/login"];

// Phase 1 excluded /api/documents, /api/offline and /api/gallery here,
// reasoning that Next.js buffers/limits request bodies for paths
// middleware runs on and that would cut off big document uploads. That's
// moot now: middleware never reads the request body (only headers/
// cookies/hostname below), and next.config's `middlewareClientMaxBodySize:
// "70mb"` experiment already raises the real limit. Worse, these three
// route groups are now wired onto withTenantContext (Phase 3's
// documents/offline/gallery port), which needs the x-broadview-tenant-slug
// header this function sets below — skipping middleware for them left
// every request to those routes 500ing with "no tenant slug header."
const EXCLUDED_API_PREFIXES: string[] = [];

function publicUrl(req: NextRequest, path: string): URL {
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const proto = req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "");
  if (host) return new URL(path, `${proto}://${host}`);
  return new URL(path, req.url);
}

function isStaticAssetPath(pathname: string): boolean {
  return (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/icons/") ||
    pathname.startsWith("/brand/") ||
    pathname.endsWith(".png") ||
    pathname.endsWith(".svg") ||
    pathname.endsWith(".ico")
  );
}

type Zone = "root" | "admin" | "tenant";

function resolveZone(hostname: string, rootDomain: string): { zone: Zone; slug: string | null } {
  if (hostname === rootDomain || hostname === `www.${rootDomain}`) return { zone: "root", slug: null };
  if (hostname === `admin.${rootDomain}`) return { zone: "admin", slug: null };
  const slug = hostname.endsWith(`.${rootDomain}`) ? hostname.slice(0, -(`.${rootDomain}`.length)) : hostname;
  return { zone: "tenant", slug };
}

// Three namespaces share one Next.js app, told apart by hostname:
//   <rootDomain> / www.<rootDomain>  -> marketing site      (real segment: /marketing/*)
//   admin.<rootDomain>               -> super-admin panel   (real segment: /admin-panel/*)
//   <slug>.<rootDomain>              -> a tenant workspace  (legacy GRIMS pages, unprefixed)
//
// Tenant pages are unprefixed (this is the ported GRIMS app, whose routes
// already live at top-level paths like /login, /dashboard). That means
// /marketing/* and /admin-panel/* are real files sitting right next to
// them — so a tenant subdomain request for one of those real paths is
// explicitly rejected below. Without that check, a logged-in tenant user
// could browse straight to /admin-panel/tenants on their own subdomain and
// render the super-admin tenant list (middleware's hostname branch alone
// would never have stopped it, since Next.js resolves routes by path, not
// by which "zone" a request logically belongs to).
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (isStaticAssetPath(pathname)) return NextResponse.next();

  const host = req.headers.get("host") ?? "";
  const hostname = host.split(":")[0];
  const rootDomain = process.env.ROOT_DOMAIN ?? "localhost";
  const { zone, slug } = resolveZone(hostname, rootDomain);

  const isApi = pathname.startsWith("/api/");
  if (isApi && EXCLUDED_API_PREFIXES.some((p) => pathname.startsWith(p))) {
    return NextResponse.next();
  }

  if (pathname.startsWith("/admin-panel") && zone !== "admin") {
    return new NextResponse("Not found", { status: 404 });
  }
  if (pathname.startsWith("/marketing") && zone !== "root") {
    return new NextResponse("Not found", { status: 404 });
  }

  if (zone === "root") {
    if (isApi) return NextResponse.next();
    const url = req.nextUrl.clone();
    // Same double-prefix hazard as the admin zone below: a direct hit on an
    // already-prefixed path (e.g. a bookmark or an old absolute callback URL)
    // must not be rewritten again into "/marketing/marketing/...".
    url.pathname = pathname === "/"
      ? "/marketing"
      : pathname.startsWith("/marketing")
        ? pathname
        : `/marketing${pathname}`;
    return NextResponse.rewrite(url);
  }

  if (zone === "admin") {
    if (!isApi) {
      const hasAdminSession = Boolean(req.cookies.get(ADMIN_SESSION_COOKIE)?.value);
      // ADMIN_PUBLIC_PATHS is written in already-prefixed form ("/admin-panel/login"),
      // since that's the literal path the redirect below sends unauthenticated
      // visitors to and the browser then re-requests verbatim.
      const isPublic = ADMIN_PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
      if (!hasAdminSession && !isPublic && pathname !== "/") {
        return NextResponse.redirect(publicUrl(req, "/admin-panel/login"));
      }
      const url = req.nextUrl.clone();
      // pathname is already prefixed when it's the literal redirect target above
      // (or a direct link to it) — prefixing it again would 404 on a path that
      // doesn't exist ("/admin-panel/admin-panel/login").
      url.pathname = pathname === "/"
        ? "/admin-panel/tenants"
        : pathname.startsWith("/admin-panel")
          ? pathname
          : `/admin-panel${pathname}`;
      return NextResponse.rewrite(url);
    }
    return NextResponse.next();
  }

  // zone === "tenant"
  if (!slug) {
    return new NextResponse("Not found", { status: 404 });
  }

  if (!isApi) {
    const hasTenantSession = Boolean(req.cookies.get(TENANT_SESSION_COOKIE)?.value);
    const isPublic = TENANT_PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
    if (!hasTenantSession && !isPublic) {
      return NextResponse.redirect(publicUrl(req, "/login"));
    }
    if (pathname === "/" && hasTenantSession) {
      return NextResponse.redirect(publicUrl(req, "/dashboard"));
    }
  }

  const response = NextResponse.next();
  response.headers.set(TENANT_SLUG_HEADER, slug);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
