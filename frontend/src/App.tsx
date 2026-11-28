import { useEffect, useState } from "react";

type Health = "checking" | "ok" | "down";

export default function App() {
  const [health, setHealth] = useState<Health>("checking");

  useEffect(() => {
    fetch("/api/health")
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((data: { ok: boolean }) => setHealth(data.ok ? "ok" : "down"))
      .catch(() => setHealth("down"));
  }, []);

  const label = { checking: "Checking backend…", ok: "Backend connected", down: "Backend not reachable" }[health];

  return (
    <main className="mx-auto max-w-2xl px-4 py-12">
      <h1 className="text-3xl font-semibold">FineLife</h1>
      <p className="mt-2 text-neutral-600">Lecture to interactive notes</p>
      <p data-testid="health" className="mt-6 text-sm">
        {label}
      </p>
    </main>
  );
}
