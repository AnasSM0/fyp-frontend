import { cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { cn } from "@/lib/utils";

type ControlProps = {
  id?: string;
  className?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean | "true" | "false";
};

/** Shared control styling for inputs, selects and textareas used inside Field. */
export const fieldControlClass =
  "w-full rounded-control border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-3.5 text-[15px] text-[var(--color-text-primary)] outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-[var(--color-text-secondary)]/70 focus:border-[var(--color-accent)] focus:shadow-[var(--shadow-focus)] aria-[invalid=true]:border-rose-500 disabled:opacity-60";

/** Label, control, hint and error. Keeps the control's own id, name and placeholder. */
export function Field({
  label,
  id,
  hint,
  error,
  className,
  children,
}: {
  label: ReactNode;
  id: string;
  hint?: ReactNode;
  error?: string;
  className?: string;
  children: ReactElement<ControlProps>;
}) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [children.props["aria-describedby"], hintId, errorId].filter(Boolean).join(" ") || undefined;
  const isTextArea = isValidElement(children) && children.type === "textarea";

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-[13px] font-medium text-[var(--color-text-primary)]">
        {label}
      </label>
      {cloneElement(children, {
        id,
        "aria-describedby": describedBy,
        "aria-invalid": error ? true : children.props["aria-invalid"],
        className: cn(fieldControlClass, isTextArea ? "min-h-[120px] py-3 leading-6" : "h-11", children.props.className),
      })}
      {hint ? (
        <p id={hintId} className="text-[13px] text-[var(--color-text-secondary)]">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-[13px] text-rose-600 dark:text-rose-400">
          {error}
        </p>
      ) : null}
    </div>
  );
}
