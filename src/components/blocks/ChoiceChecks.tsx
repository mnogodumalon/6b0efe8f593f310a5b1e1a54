import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';

/**
 * ChoiceChecks — SEVERAL of a few options, one checkbox each (a multiple choice of a lookup, or
 * several records of a list a public page shows). The value is the list of chosen keys; the
 * binding is the form's `records(key)` (a `string[]`, required = at least one).
 *
 *   <ChoiceChecks {...form.records('interessen')} options={form.choice('interessen').options} />
 *
 * The group carries the form's field id, so an error summary's link lands on it. Each row is a
 * 44-px thumb target.
 */
export interface ChoiceChecksProps {
  id: string;
  selectedIds: string[];
  onToggle: (key: string) => void;
  options: Array<{ key: string; label: string }>;
  invalid?: boolean;
  'aria-describedby'?: string;
  'aria-labelledby'?: string;
  className?: string;
}

export function ChoiceChecks({ id, selectedIds, onToggle, options, invalid, className = '', ...aria }: ChoiceChecksProps) {
  return (
    <div
      id={id}
      tabIndex={-1}
      role="group"
      aria-invalid={invalid || undefined}
      aria-describedby={aria['aria-describedby']}
      aria-labelledby={aria['aria-labelledby'] ?? `${id}-label`}
      className={`flex flex-col gap-1 rounded-2xl outline-none ${invalid ? 'ring-2 ring-destructive/40 ring-offset-2 ring-offset-background' : ''} ${className}`}
      data-journey-checks=""
    >
      {options.map(opt => {
        const box = `${id}_${opt.key}`;
        return (
          <div key={opt.key} className="flex min-h-11 items-center gap-3">
            <Checkbox id={box} checked={selectedIds.includes(opt.key)} onCheckedChange={() => onToggle(opt.key)} />
            <Label htmlFor={box} className="font-normal leading-snug">{opt.label}</Label>
          </div>
        );
      })}
    </div>
  );
}

export default ChoiceChecks;
