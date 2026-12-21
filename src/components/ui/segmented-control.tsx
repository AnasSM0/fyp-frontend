"use client";

import { cn } from "@/lib/utils";

/** Linear-style segmented group. Items are buttons with aria-pressed, so name-based selectors keep working. */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn("inline-flex w-fit max-w-full gap-0.5 self-start overflow-x-auto rounded-[6px] bg-[var(--color-bg-subtle)] p-0.5", className)}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "h-[26px] shrink-0 whitespace-nowrap rounded-[4px] px-3 text-[13px] font-medium transition-[background-color,color,box-shadow,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.98] motion-reduce:transition-none",
              active
                ? "bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-[var(--shadow-raise),0_0_0_1px_var(--color-border-subtle)]"
                : "text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
