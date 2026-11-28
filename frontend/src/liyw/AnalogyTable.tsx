import type { AnalogyPair } from "../api.ts";

/** What stands for what: the interest's things next to the lecture's real terms. */
export default function AnalogyTable({ pairs, interest }: { pairs: AnalogyPair[]; interest: string }) {
  if (pairs.length === 0) return null;
  return (
    <table className="w-full border-collapse text-left text-sm">
      <caption className="mb-2 text-left text-base font-semibold">What stands for what</caption>
      <thead>
        <tr className="border-b border-neutral-300">
          <th scope="col" className="py-1.5 pr-3 font-medium text-neutral-700">
            In {interest}
          </th>
          <th scope="col" className="py-1.5 font-medium text-neutral-700">
            In the lecture
          </th>
        </tr>
      </thead>
      <tbody>
        {pairs.map((p) => (
          <tr key={p.analogy} className="border-b border-neutral-200 last:border-0">
            <td className="py-1.5 pr-3 align-top break-words">{p.analogy}</td>
            <td className="py-1.5 align-top font-medium break-words">{p.concept}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
