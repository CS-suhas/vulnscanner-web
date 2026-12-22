import { Plus, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { useFieldArray, useFormContext } from 'react-hook-form';
import { HelpTrigger } from '../HelpTrigger';
import type { ScanFormValues } from './scanFormMapper';

interface SourceOption<T extends string> {
  value: T;
  label: string;
}

export function SourceSegmentedToggle<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: SourceOption<T>[];
  onChange: (next: T) => void;
}) {
  return (
    <div className="inline-flex rounded-md border border-zinc-200 bg-[#F2F2EE] p-0.5 text-xs font-medium">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          onClick={() => onChange(opt.value)}
          className={`rounded px-3 py-1 transition ${
            value === opt.value
              ? 'bg-white text-zinc-900 shadow-xs'
              : 'text-zinc-600 hover:text-zinc-900'
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

interface KeyValueListFieldProps {
  name: 'sets' | 'subst';
  title: string;
  helpTopicId: string;
  addLabel: string;
  emptyHint: ReactNode;
  keyPlaceholder: string;
  valuePlaceholder: string;
  separator: string;
  removeAriaLabel: string;
  onOpenHelp: (topicId: string) => void;
}

export function KeyValueListField({
  name,
  title,
  helpTopicId,
  addLabel,
  emptyHint,
  keyPlaceholder,
  valuePlaceholder,
  separator,
  removeAriaLabel,
  onOpenHelp,
}: KeyValueListFieldProps) {
  const { control, register } = useFormContext<ScanFormValues>();
  const { fields, append, remove } = useFieldArray({ control, name });

  return (
    <div className="space-y-2 border-t border-zinc-100 pt-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-medium text-zinc-700">{title}</span>
          <HelpTrigger topicId={helpTopicId} onOpenHelp={onOpenHelp} />
        </div>
        <button
          type="button"
          onClick={() => append({ key: '', value: '' })}
          className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50"
        >
          <Plus className="h-3 w-3 text-zinc-500" />
          {addLabel}
        </button>
      </div>
      {fields.length === 0 ? (
        <p className="text-xs text-zinc-400">{emptyHint}</p>
      ) : (
        <div className="space-y-2">
          {fields.map((field, index) => (
            <div key={field.id} className="flex items-center gap-2">
              <input
                type="text"
                placeholder={keyPlaceholder}
                {...register(`${name}.${index}.key`)}
                className="w-1/2 rounded-md border border-zinc-300 bg-white px-3 py-1.5 font-mono text-xs text-zinc-900 focus:border-zinc-900 focus:outline-none"
              />
              <span className="text-xs font-semibold text-zinc-400">{separator}</span>
              <input
                type="text"
                placeholder={valuePlaceholder}
                {...register(`${name}.${index}.value`)}
                className="w-1/2 rounded-md border border-zinc-300 bg-white px-3 py-1.5 font-mono text-xs text-zinc-900 focus:border-zinc-900 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => remove(index)}
                className="rounded-md border border-zinc-200 p-1.5 text-zinc-400 hover:text-red-700"
                aria-label={removeAriaLabel}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface StringListFieldProps {
  name: 'extraImages';
  description?: string;
  placeholder: string;
  addLabel: string;
  removeAriaLabel: string;
}

export function StringListField({
  name,
  description,
  placeholder,
  addLabel,
  removeAriaLabel,
}: StringListFieldProps) {
  const { control, register } = useFormContext<ScanFormValues>();
  const { fields, append, remove } = useFieldArray({ control, name });

  return (
    <div className="space-y-2 rounded-md border border-zinc-200 bg-[#F7F7F5] p-3">
      {description ? <p className="text-xs text-zinc-500">{description}</p> : null}
      {fields.map((field, index) => (
        <div key={field.id} className="flex gap-2">
          <input
            type="text"
            placeholder={placeholder}
            {...register(`${name}.${index}.value`)}
            className="flex-1 rounded-md border border-zinc-300 bg-white px-3 py-1.5 font-mono text-xs text-zinc-900 focus:border-zinc-900 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => remove(index)}
            className="rounded-md border border-zinc-200 bg-white p-1.5 text-zinc-400 hover:text-red-700"
            aria-label={removeAriaLabel}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => append({ value: '' })}
        className="inline-flex items-center gap-1 rounded-md border border-dashed border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:border-zinc-500 hover:text-zinc-900"
      >
        <Plus className="h-3.5 w-3.5" />
        {addLabel}
      </button>
    </div>
  );
}
