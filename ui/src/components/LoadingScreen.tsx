import { Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

interface LoadingScreenProps {
  label?: string;
  /** Fill the viewport (boot/auth). Set false for in-layout route loading. */
  fullScreen?: boolean;
  className?: string;
}

/**
 * Branded loading state: pulsing logo tile, bouncing dots, and a short label.
 * Pure CSS animation — no dependencies, respects reduced motion via Tailwind's
 * motion-safe variants where it matters.
 */
export function LoadingScreen({
  label = "Loading…",
  fullScreen = true,
  className,
}: LoadingScreenProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex flex-col items-center justify-center gap-4 bg-background",
        fullScreen ? "fixed inset-0 z-50" : "min-h-[320px] w-full py-12",
        className,
      )}
    >
      <div className="relative flex size-14 items-center justify-center">
        <span
          aria-hidden
          className="absolute inset-0 rounded-2xl border border-primary/25 motion-safe:animate-ping"
        />
        <span
          aria-hidden
          className="absolute -inset-2 rounded-3xl bg-primary/5 blur-xl"
        />
        <span className="relative flex size-14 items-center justify-center rounded-2xl border border-border bg-card shadow-sm">
          <Sparkles className="size-6 text-primary" />
        </span>
      </div>

      <div className="flex items-center gap-1.5" aria-hidden>
        {[0, 1, 2].map((index) => (
          <span
            key={index}
            className="size-1.5 rounded-full bg-primary/70 motion-safe:animate-bounce"
            style={{ animationDelay: `${index * 150}ms`, animationDuration: "900ms" }}
          />
        ))}
      </div>

      <div className="text-center">
        <p className="text-sm font-semibold tracking-tight text-foreground">{label}</p>
        <p className="mt-0.5 text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
          Mithuna control plane
        </p>
      </div>
      <span className="sr-only">Loading</span>
    </div>
  );
}
