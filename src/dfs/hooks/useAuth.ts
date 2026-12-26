import { useAuthStore } from "../../lib/auth/auth-store";
import type { User } from "../lib/schemas";

export const ME_KEY = ["me"];

/** The signed-in EthioPost user (loaded by AuthGuard from /auth/me). */
export function useMe() {
  const data = useAuthStore((s) => s.user) as unknown as User | null;
  return { data: data ?? undefined, isLoading: !data };
}
