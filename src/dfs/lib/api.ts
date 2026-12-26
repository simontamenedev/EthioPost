import type { z } from "zod";
import { api as request } from "../../lib/api/client";

export { ApiError } from "../../lib/api/client";

type Options = {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  form?: FormData;
  query?: Record<string, string | undefined | null>;
  schema?: z.ZodTypeAny;
};

/** DFS call signature on top of the EthioPost client (same token, same 401 handling). */
export async function api<T = unknown>(path: string, { method, body, form, query, schema }: Options = {}): Promise<T> {
  const data = await request<unknown>(path, { method, json: body, formData: form, query });
  return (schema ? schema.parse(data) : data) as T;
}
