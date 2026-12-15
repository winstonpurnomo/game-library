import type { ReactNode } from "react";

/** Dark bubble shown on hover/focus of its group parent. */
export function Bubble({
  className,
  children,
}: {
  className: string;
  children: ReactNode;
}) {
  return (
    <span
      role="tooltip"
      className={[
        "pointer-events-none absolute z-30 w-max max-w-56 rounded-sm bg-[#2a1d12] px-2.5 py-1.5 text-left text-xs leading-snug font-normal tracking-normal normal-case not-italic text-[#f4dcae] opacity-0 shadow-[0_6px_16px_rgb(0_0_0/0.35)] transition-opacity duration-150",
        className,
      ].join(" ")}
    >
      {children}
    </span>
  );
}

const PLACEMENT = {
  right: "top-1/2 left-full ml-2 -translate-y-1/2",
  "below-start": "top-full left-0 mt-2",
  "below-end": "top-full right-0 mt-2",
} as const;

/** A label (or bare ⓘ) that reveals a hint on hover, focus or tap. */
export function InfoTip({
  label,
  hint,
  placement = "right",
  className = "",
}: {
  label?: ReactNode;
  hint: ReactNode;
  placement?: keyof typeof PLACEMENT;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label ? undefined : "More info"}
      className={[
        "group/tip relative inline-flex cursor-help items-center gap-1 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-current/40",
        className,
      ].join(" ")}
    >
      {label ? (
        <span className="underline decoration-current/50 decoration-dotted underline-offset-4">
          {label}
        </span>
      ) : null}
      <span aria-hidden className="opacity-70">
        ⓘ
      </span>
      <Bubble
        className={`${PLACEMENT[placement]} group-hover/tip:opacity-100 group-focus/tip:opacity-100`}
      >
        {hint}
      </Bubble>
    </button>
  );
}
