import { Box, CheckCircle2 } from 'lucide-react';
import type { IgnoredSchema, ImageResultSchema } from '../../api/generated/model';

export function ImagesTab({
  images,
  onScanSingleImage,
}: {
  images: ImageResultSchema[];
  onScanSingleImage?: (ref: string) => void;
}) {
  return (
    <section className="overflow-hidden rounded-md border border-zinc-200 bg-white">
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-zinc-200 text-left text-xs">
          <thead className="bg-[#F7F7F5] text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            <tr>
              <th className="px-4 py-2.5">Image</th>
              <th className="px-4 py-2.5">Digest</th>
              <th className="px-4 py-2.5">Packages</th>
              <th className="px-4 py-2.5">Origin</th>
              <th className="px-4 py-2.5">State</th>
              {onScanSingleImage ? <th className="px-4 py-2.5 text-right">Action</th> : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {images.map((img, idx) => (
              <tr key={idx}>
                <td className="px-4 py-2.5 font-mono text-zinc-800">
                  <div>{img.ref}</div>
                  {img.requested ? (
                    <div className="text-[10px] text-zinc-400">requested {img.requested}</div>
                  ) : null}
                </td>
                <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-500">
                  {img.digest || '—'}
                </td>
                <td className="px-4 py-2.5 tabular-nums text-zinc-700">{img.packages ?? 0}</td>
                <td className="px-4 py-2.5 text-zinc-600">{(img.origins ?? []).join(', ') || '—'}</td>
                <td className="px-4 py-2.5">
                  {img.error ? (
                    <div>
                      <div className="font-medium text-red-700">{img.error}</div>
                      {img.hint ? <div className="text-zinc-500">{img.hint}</div> : null}
                    </div>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800">
                      <CheckCircle2 className="h-3 w-3" />
                      scanned
                    </span>
                  )}
                </td>
                {onScanSingleImage ? (
                  <td className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => onScanSingleImage(img.ref)}
                      className="inline-flex items-center gap-1 rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 hover:border-zinc-400 hover:text-zinc-900"
                    >
                      <Box className="h-3 w-3" />
                      Scan Image
                    </button>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function IgnoredTab({ ignored }: { ignored: IgnoredSchema[] }) {
  return (
    <section className="overflow-hidden rounded-md border border-zinc-200 bg-white">
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-zinc-200 text-left text-xs">
          <thead className="bg-[#F7F7F5] text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            <tr>
              <th className="px-4 py-2.5">Advisory</th>
              <th className="px-4 py-2.5">Package</th>
              <th className="px-4 py-2.5">Reason</th>
              <th className="px-4 py-2.5">Until</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {ignored.map((item, idx) => (
              <tr key={idx}>
                <td className="px-4 py-2.5 font-mono text-zinc-800">{item.vulnerability.id}</td>
                <td className="px-4 py-2.5 text-zinc-700">
                  {item.component.name}@{item.component.version}
                </td>
                <td className="px-4 py-2.5 text-zinc-600">{item.reason || '—'}</td>
                <td className="px-4 py-2.5 font-mono text-zinc-500">{item.until || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
