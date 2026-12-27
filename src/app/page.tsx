import { cookies } from "next/headers";
import { Source_Sans_3 } from "next/font/google";
import { SESSION_COOKIE } from "../lib/auth/constants";
import LandingView from "./features/landing/LandingView";

const font = Source_Sans_3({ subsets: ["latin"] });

// This page reads the session cookie, so let it render at request time.
export const instant = false;

export default async function Page() {
  const signedIn = Boolean((await cookies()).get(SESSION_COOKIE)?.value);
  return <LandingView signedIn={signedIn} fontClass={font.className} />;
}