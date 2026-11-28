import { cn } from "@/lib/utils";

interface AgentMascotProps {
  /** 0 â†’ fully disabled, 1 â†’ fully coloured/online. */
  progress: number;
  className?: string;
}

/**
 * Chibi mascot that charges up from the feet as the agent form is completed:
 * a dimmed grayscale base with the coloured artwork revealed by a bottom-up
 * clip, plus a glowing energy line at the fill boundary.
 */
export function AgentMascot({ progress, className }: AgentMascotProps) {
  const pct = Math.round(Math.max(0, Math.min(1, progress)) * 100);
  const online = pct >= 100;
  const energized = pct > 0;

  return (
    <div className={cn("relative flex flex-col items-center gap-2", className)}>
      <div className="relative h-[280px] w-[200px] select-none">
        {energized ? (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-6 rounded-full bg-emerald-400/15 blur-2xl"
            style={{ opacity: 0.3 + (pct / 100) * 0.7 }}
          />
        ) : null}

        {/* Disabled silhouette */}
        <img
          src="/full-colored-transparent.png"
          alt=""
          aria-hidden
          draggable={false}
          className="absolute inset-0 h-full w-full object-contain opacity-25 grayscale"
        />

        {/* Colour reveal from the feet up */}
        <img
          src="/full-colored-transparent.png"
          alt=""
          draggable={false}
          className="absolute inset-0 h-full w-full object-contain transition-[clip-path] duration-700 ease-out"
          style={{ clipPath: `inset(${100 - pct}% 0 0 0)` }}
        />

        {/* Energy boundary */}
        {energized && !online ? (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-6 h-px bg-emerald-400/80 shadow-[0_0_10px_2px_rgba(16,185,129,0.45)]"
            style={{ top: `${100 - pct}%` }}
          />
        ) : null}

        {online ? (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 animate-pulse rounded-[40%] ring-2 ring-emerald-400/30"
          />
        ) : null}
      </div>

      <div className="text-center">
        <p
          className={cn(
            "text-sm font-bold tabular-nums",
            online ? "text-emerald-600" : "text-foreground",
          )}
        >
          {online ? "Online" : `${pct}% online`}
        </p>
        <p className="text-[11px] text-muted-foreground">
          {online ? "your lead agent is ready" : "filling in as you configure"}
        </p>
      </div>

      <div className="h-1 w-32 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-emerald-500 transition-[width] duration-700 ease-out"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
