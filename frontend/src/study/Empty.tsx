import type { ReactNode } from "react";

export function Empty({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="rounded-xl border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-600">
      {children}
    </p>
  );
}
