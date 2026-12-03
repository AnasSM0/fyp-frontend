"use client";

import { cn } from "@/lib/utils";

/** Apple-style pill group. Items are buttons with aria-pressed, so name-based selectors keep working. */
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
      className={cn("inline-flex w-fit max-w-full gap-0.5 self-start overflow-x-auto rounded-full bg-[var(--color-bg-secondary)] p-1", className)}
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
              "h-8 shrink-0 whitespace-nowrap rounded-full px-3.5 text-[13px] font-medium transition-[background-color,color,box-shadow] duration-150 active:scale-[0.97]",
              active
                ? "bg-[var(--color-bg-primary)] text-[var(--color-text-primary)] shadow-[0_1px_3px_rgba(0,0,0,0.12)] dark:bg-[#2C2C2E]"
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
