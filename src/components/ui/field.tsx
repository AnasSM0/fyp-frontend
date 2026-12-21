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
  "w-full rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-[var(--color-text-primary)] outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-[var(--color-text-muted)] focus:border-[var(--color-accent)] focus:shadow-[var(--shadow-focus)] aria-[invalid=true]:border-[var(--color-error)] disabled:opacity-60";

/** Label, control, hint and error. Keeps the control's own id, name and placeholder. */
export function Field({
  label,
  id,
  hint,
  error,
  size = "md",
  className,
  children,
}: {
  label: ReactNode;
  id: string;
  hint?: ReactNode;
  error?: string;
  /** md is 30px for app screens, lg is 38px for sign in and sign up. */
  size?: "md" | "lg";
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
        className: cn(fieldControlClass, isTextArea ? "min-h-[120px] py-2 text-[13px] leading-6" : size === "lg" ? "h-[38px] text-[14px]" : "h-[30px] text-[13px]", children.props.className),
      })}
      {hint ? (
        <p id={hintId} className="text-[12.5px] text-[var(--color-text-secondary)]">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-[12.5px] text-[var(--color-error)]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
