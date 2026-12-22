import type { UncheckedSchema } from '../../api/generated/model';

interface UncheckedTabProps {
  unchecked: UncheckedSchema[];
  warnings: string[];
}

export function UncheckedTab({ unchecked, warnings }: UncheckedTabProps) {
  return (
    <div className="space-y-4">
      {unchecked.length > 0 ? (
        <section className="overflow-hidden rounded-md border border-zinc-200 bg-white">
          <div className="border-b border-zinc-200 bg-[#F7F7F5] px-4 py-2.5 text-xs font-semibold text-zinc-900">
            Not Checked ({unchecked.length})
          </div>
          <table className="min-w-full divide-y divide-zinc-200 text-left text-xs">
            <thead className="bg-[#F7F7F5] text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-4 py-2.5">Target</th>
                <th className="px-4 py-2.5">Reason &amp; Next Step</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {unchecked.map((u, idx) => (
                <tr key={idx}>
                  <td className="px-4 py-2.5 font-mono text-zinc-800">{u.target}</td>
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-red-700">{u.error}</div>
                    {u.hint ? <div className="mt-0.5 text-zinc-600">Next step: {u.hint}</div> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      {warnings.length > 0 ? (
        <section className="rounded-md border border-zinc-200 border-l-4 border-l-amber-500 bg-white p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-900">
            Warnings ({warnings.length})
          </h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-zinc-700">
            {warnings.map((w, idx) => (
              <li key={idx}>{w}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
