import type { Messages } from "../i18n/types";
import { ApiError } from "./client";

/** A friendly, translated sentence for an API error; the backend's `detail` is shown under it. */
export function friendlyError(t: Messages, e: unknown): { message: string; detail: string | null } {
  if (!(e instanceof ApiError)) return { message: t.errors.generic, detail: e instanceof Error ? e.message : null };
  const byStatus: Record<number, string> = {
    0: t.errors.network,
    404: t.errors.http404,
    409: t.errors.http409,
    413: t.errors.http413,
    415: t.errors.http415,
    422: t.errors.http422,
  };
  return { message: byStatus[e.status] ?? t.errors.generic, detail: e.status === 0 ? null : e.detail };
}
