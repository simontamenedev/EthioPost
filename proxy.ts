import { NextResponse, type NextRequest } from "next/server";
import { HOME_PATH, LOGIN_PATH, SESSION_COOKIE } from "./src/lib/auth/constants";

/**
 * Server-side redirect for first paint:
 *   "/" (landing) → open to everyone
 *   guest         → any private page  ⇒  /login?next=<path>
 *   signed in     → /login            ⇒  HOME_PATH (/dashboard)
 * The cookie only says "a session exists"; the API still verifies the Bearer token on every call.
 */
const LANDING_PATH = "/";
const PUBLIC_PATHS = [LOGIN_PATH, "/forgot-password", "/reset-password"];

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const hasSession = Boolean(request.cookies.get(SESSION_COOKIE)?.value);
  const isLogin = pathname === LOGIN_PATH;
  const isPublic =
    pathname === LANDING_PATH ||
    PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  if (!hasSession && !isPublic) {
    const url = new URL(LOGIN_PATH, request.url);
    if (pathname !== HOME_PATH) url.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(url);
  }

  if (hasSession && isLogin) {
    return NextResponse.redirect(new URL(HOME_PATH, request.url));
  }

  return NextResponse.next();
}

export const config = {
  // skip Next internals, API routes and anything with a file extension (/brand/*.svg, favicon…)
  matcher: ["/((?!api|_next/static|_next/image|.*\\..*).*)"],
};