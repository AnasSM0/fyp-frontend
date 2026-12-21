import Link from "next/link";
import { ChevronRight, Loader2 } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Kbd } from "./kbd";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "plain";
type Size = "sm" | "md" | "lg";

export type ButtonProps = {
  variant?: Variant;
  size?: Size;
  href?: string;
  loading?: boolean;
  /** Optional trailing key hint, such as "Enter". */
  kbd?: string;
  children?: ReactNode;
} & ButtonHTMLAttributes<HTMLButtonElement>;

const SIZE: Record<Size, string> = {
  sm: "h-[26px] px-2.5 text-[12.5px]",
  md: "h-[30px] px-3 text-[13px]",
  lg: "h-[38px] px-4 text-[14px]",
};

const VARIANT: Record<Variant, string> = {
  primary: "bg-[var(--color-accent)] text-white hover:bg-[var(--color-accent-hover)]",
  secondary:
    "border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-[var(--shadow-raise)] hover:bg-[var(--color-bg-subtle)]",
  ghost: "text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]",
  danger: "bg-[var(--color-error)] text-[var(--color-bg-secondary)] hover:opacity-90",
  plain: "text-[var(--color-accent-ink)] hover:underline underline-offset-4",
};

/** Linear-style button. Renders a Next Link when `href` is set. Press feedback is built in. */
export function Button({
  variant = "primary",
  size = "md",
  href,
  loading = false,
  kbd,
  disabled,
  className,
  children,
  type,
  ...rest
}: ButtonProps) {
  const classes = cn(
    "inline-flex select-none items-center justify-center gap-1.5 whitespace-nowrap font-medium",
    "transition-[transform,background-color,color,box-shadow,opacity] duration-150 ease-[var(--ease-out)] active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100",
    "disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
    variant === "plain" ? "h-auto px-0 text-[inherit]" : cn("rounded-[6px]", SIZE[size]),
    VARIANT[variant],
    className
  );
  const content = (
    <>
      {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} aria-hidden /> : null}
      {children}
      {kbd ? <Kbd onAccent={variant === "primary" || variant === "danger"}>{kbd}</Kbd> : null}
      {variant === "plain" ? <ChevronRight className="h-[1em] w-[1em] shrink-0" strokeWidth={2} aria-hidden /> : null}
    </>
  );

  if (href) {
    const inert = disabled || loading;
    return (
      <Link
        href={href}
        className={classes}
        data-ui="button"
        data-variant={variant}
        aria-disabled={inert || undefined}
        tabIndex={inert ? -1 : undefined}
        onClick={rest.onClick as never}
        id={rest.id}
        aria-label={rest["aria-label"]}
      >
        {content}
      </Link>
    );
  }

  return (
    <button
      type={type ?? "button"}
      className={classes}
      data-ui="button"
      data-variant={variant}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {content}
    </button>
  );
}
