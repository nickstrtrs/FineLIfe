import type { ReactNode } from "react";

export function Empty({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="rounded-card border-2 border-dashed border-line-input p-6 text-center text-secondary">
      {children}
    </p>
  );
}
