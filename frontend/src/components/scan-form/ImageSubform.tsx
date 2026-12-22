import { useFormContext } from 'react-hook-form';
import { MONO_INPUT_CLASS, type ScanFormValues } from './scanFormMapper';

export function ImageSubform() {
  const {
    register,
    watch,
    formState: { errors },
  } = useFormContext<ScanFormValues>();
  const kind = watch('kind');

  return (
    <div>
      <label htmlFor="image-ref" className="text-xs font-medium text-zinc-700">
        Image reference
      </label>
      <input
        id="image-ref"
        type="text"
        placeholder="e.g. nginx:1.27 or registry.example.com/api@sha256:..."
        {...register('ref', {
          validate: (val) =>
            kind !== 'image' || val.trim().length > 0 ? true : 'Enter a container image reference',
        })}
        className={`mt-1.5 ${MONO_INPUT_CLASS}`}
      />
      <p className="mt-1 text-xs text-zinc-500">
        Uses your configured registry credentials (e.g. <code className="font-mono">~/.docker/config.json</code>).
      </p>
      {errors.ref ? <p className="mt-1 text-xs font-medium text-red-700">{errors.ref.message}</p> : null}
    </div>
  );
}
