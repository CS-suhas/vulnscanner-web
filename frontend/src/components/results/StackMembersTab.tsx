import type { StackSchema } from '../../api/generated/model';

interface StackMembersTabProps {
  stack: StackSchema;
}

export function StackMembersTab({ stack }: StackMembersTabProps) {
  return (
    <section className="overflow-hidden rounded-md border border-zinc-200 bg-white">
      {!stack.rendered ? (
        <div className="border-b border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-900">
          Chart was not fully rendered; containers from dependency charts may be missing.
        </div>
      ) : null}
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-zinc-200 text-left text-xs">
          <thead className="bg-[#F7F7F5] text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            <tr>
              <th className="px-4 py-2.5">Workload</th>
              <th className="px-4 py-2.5">Kind</th>
              <th className="px-4 py-2.5">Image</th>
              <th className="px-4 py-2.5">Packages</th>
              <th className="px-4 py-2.5">Findings / Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {(stack.members ?? []).map((m, idx) => (
              <tr key={idx}>
                <td className="px-4 py-2.5 font-medium text-zinc-900">
                  {m.name}
                  {m.test ? (
                    <span className="ml-1.5 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-500">
                      helm test
                    </span>
                  ) : null}
                </td>
                <td className="px-4 py-2.5 text-zinc-600">{m.kind}</td>
                <td className="px-4 py-2.5 font-mono text-zinc-700">
                  <div>{m.image}</div>
                  {m.tag_from ? <div className="text-[10px] text-zinc-400">{m.tag_from}</div> : null}
                </td>
                <td className="px-4 py-2.5 tabular-nums text-zinc-700">{m.packages ?? 0}</td>
                <td className="px-4 py-2.5">
                  {m.error ? (
                    <div>
                      <div className="font-medium text-red-700">{m.error}</div>
                      {m.hint ? <div className="text-zinc-500">{m.hint}</div> : null}
                    </div>
                  ) : (
                    <div className="flex gap-1 font-mono text-[11px] tabular-nums">
                      <span
                        className="rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-red-800"
                        title="Critical"
                      >
                        C:{m.counts?.critical ?? 0}
                      </span>
                      <span
                        className="rounded border border-orange-200 bg-orange-50 px-1.5 py-0.5 text-orange-800"
                        title="High"
                      >
                        H:{m.counts?.high ?? 0}
                      </span>
                      <span
                        className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-amber-800"
                        title="Medium"
                      >
                        M:{m.counts?.medium ?? 0}
                      </span>
                      <span
                        className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-sky-800"
                        title="Low"
                      >
                        L:{m.counts?.low ?? 0}
                      </span>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
