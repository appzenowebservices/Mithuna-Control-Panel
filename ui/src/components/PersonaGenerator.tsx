import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Agent } from "@paperclipai/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { agentsApi } from "../api/agents";
import { authApi } from "../api/auth";
import { queryKeys } from "../lib/queryKeys";
import { Clock, Loader2, MapPin, MoonStar, Orbit, Telescope } from "lucide-react";

type SoulFile = { path: string; size: number };

function formatBytes(size: number) {
  if (!Number.isFinite(size) || size <= 0) return "0 B";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function formatBirth(value?: string | Date | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

const darkInputClass =
  "h-9 border-sky-400/20 bg-sky-950/40 text-sm text-sky-50 placeholder:text-sky-300/35 focus-visible:ring-sky-400/40";

export function AgentSoulControl({
  agent,
  companyId,
}: {
  agent: Agent;
  companyId?: string;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const { data: bundle } = useQuery({
    queryKey: queryKeys.agents.instructionsBundle(agent.id),
    queryFn: () => agentsApi.instructionsBundle(agent.id, companyId),
  });
  const { data: session } = useQuery({
    queryKey: queryKeys.auth.session,
    queryFn: () => authApi.getSession(),
    staleTime: 60_000,
  });
  const currentUserId = session?.user?.id ?? session?.session?.userId ?? null;
  const natalSource = typeof agent.metadata?.natalSource === "string" ? agent.metadata.natalSource : "self";
  const natalSourceUserId =
    typeof agent.metadata?.natalSourceUserId === "string" ? agent.metadata.natalSourceUserId : null;
  const isTwin = natalSource === "human";
  const isMyTwin = isTwin && Boolean(currentUserId) && natalSourceUserId === currentUserId;
  const [sourceMode, setSourceMode] = useState<"self" | "human">(isMyTwin ? "human" : "self");

  useEffect(() => {
    if (isMyTwin) setSourceMode("human");
  }, [isMyTwin]);

  const soulFile: SoulFile | null = useMemo(() => {
    return (bundle?.files ?? []).find((file) => {
      const basename = file.path.split("/").pop()?.toLowerCase();
      return basename === "soul.md" || basename === "soul.template.md";
    }) ?? null;
  }, [bundle]);

  const vectorsReady = Boolean(
    agent.natalChartVectors && Object.keys(agent.natalChartVectors).length > 0,
  );
  const birthLabel = formatBirth(agent.natalBirthDateTime);

  const [birthDateTime, setBirthDateTime] = useState(() => {
    const d = new Date();
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16);
  });
  const [latitude, setLatitude] = useState("28.6139");
  const [longitude, setLongitude] = useState("77.2090");
  const [placeName, setPlaceName] = useState("New Delhi");
  const [coordinateSystem, setCoordinateSystem] = useState<"SIDEREAL" | "TROPICAL">("SIDEREAL");
  const [useNow, setUseNow] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const generate = useMutation({
    mutationFn: async () => {
      setError(null);
      const payload: Record<string, unknown> = {
        placeName: placeName.trim() || undefined,
        coordinateSystem,
        filePath: "SOUL.template.md",
      };
      if (sourceMode === "human" && currentUserId) {
        payload.sourceUserId = currentUserId;
      }
      if (useNow) {
        payload.useNow = true;
        if (latitude.trim()) payload.latitude = Number(latitude);
        if (longitude.trim()) payload.longitude = Number(longitude);
      } else {
        if (!birthDateTime) throw new Error("Pick a birth date/time");
        payload.birthDateTime = new Date(birthDateTime).toISOString();
        payload.latitude = Number(latitude);
        payload.longitude = Number(longitude);
      }
      return agentsApi.generatePersona(agent.id, payload as never, companyId);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.agents.instructionsBundle(agent.id) });
      queryClient.invalidateQueries({ queryKey: queryKeys.agents.detail(agent.id) });
      setOpen(false);
    },
    onError: (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
  });

  const handleUseNow = () => {
    const now = new Date();
    const iso = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    setBirthDateTime(iso);
    setUseNow(true);
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setLatitude(pos.coords.latitude.toFixed(4));
          setLongitude(pos.coords.longitude.toFixed(4));
          setPlaceName("Current location");
        },
        () => {},
      );
    }
  };

  return (
    <>
      {soulFile ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          title={`${soulFile.path} · ${vectorsReady ? "natal vectors ready" : "natal vectors pending"}`}
          className="group inline-flex max-w-full items-center gap-2 rounded-full border border-sky-400/30 bg-[#060d18] px-3 py-1.5 text-left text-sky-50 shadow-sm transition-colors hover:border-sky-300/50 hover:bg-[#0a1830]"
        >
          <span className="relative grid h-6 w-6 shrink-0 place-items-center rounded-full border border-sky-400/30 bg-sky-400/10">
            <Orbit className="h-3.5 w-3.5 text-sky-300" />
            <span
              className={cn(
                "absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full border border-[#060d18]",
                vectorsReady ? "bg-emerald-400" : "bg-amber-400",
              )}
            />
          </span>
          <span className="min-w-0">
            <span className="block text-[9px] font-black uppercase tracking-[0.18em] text-sky-300/70">
              SOUL
            </span>
            <span className="block truncate text-[11px] font-semibold">
              {isMyTwin ? "Your twin" : isTwin ? "Digital twin" : vectorsReady ? "Generated" : "Vectors pending"}
            </span>
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          title="Generate a SOUL persona from a natal chart"
          className="inline-flex max-w-full items-center gap-2 rounded-full border border-sky-400/40 bg-[#060d18] px-3 py-1.5 text-[10px] font-black uppercase tracking-[0.16em] text-sky-100 shadow-sm transition-colors hover:border-sky-300/60 hover:bg-[#0a1830]"
        >
          <MoonStar className="h-3.5 w-3.5 shrink-0 text-sky-300" />
          <span className="truncate">Give SOUL</span>
        </button>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto border-sky-400/30 bg-[#060d18] p-5 text-sky-50 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sky-50">
              <Orbit className="h-4 w-4 text-sky-300" /> Agent SOUL
            </DialogTitle>
            <DialogDescription className="text-sky-200/65">
              Manual ensoulment only. This writes <span className="font-mono">SOUL.template.md</span> from the
              natal chart and never runs automatically at agent creation.
            </DialogDescription>
          </DialogHeader>

          {soulFile ? (
            <div className="space-y-2 rounded-lg border border-sky-400/20 bg-sky-400/5 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-sky-100">SOUL generated</p>
                <div className="flex flex-wrap gap-1.5">
                  {isTwin && (
                    <span className="rounded-full border border-violet-400/30 bg-violet-400/10 px-2 py-0.5 text-[9px] font-black uppercase tracking-widest text-violet-200">
                      {isMyTwin ? "Your twin" : "Digital twin"}
                    </span>
                  )}
                  <span className="rounded-full border border-sky-400/30 bg-sky-400/10 px-2 py-0.5 text-[9px] font-black uppercase tracking-widest text-sky-200">
                    Active
                  </span>
                </div>
              </div>
              <p className="truncate font-mono text-[10px] text-sky-300/60">
                {soulFile.path} · {formatBytes(soulFile.size)}
              </p>
              <div className="flex flex-wrap gap-1.5">
                <span
                  className={
                    vectorsReady
                      ? "rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[9px] font-bold text-emerald-200"
                      : "rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[9px] font-bold text-amber-200"
                  }
                >
                  {vectorsReady ? "Chart vectors ready" : "Vectors pending"}
                </span>
                {birthLabel && (
                  <span className="max-w-full truncate rounded-full border border-sky-400/20 bg-sky-400/5 px-2 py-0.5 text-[9px] font-medium text-sky-200/70">
                    Birth: {birthLabel}
                  </span>
                )}
              </div>
              {!vectorsReady && (
                <p className="text-[11px] leading-relaxed text-amber-200/80">
                  The template exists, but natal vectors are missing. Regenerate while Astrologics is reachable
                  to fill the chart.
                </p>
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-sky-400/25 bg-sky-400/5 p-3 text-[11px] leading-relaxed text-sky-200/65">
              No soul yet. This agent runs on the default identity until a persona is generated here.
            </div>
          )}

          <div className="rounded-lg border border-sky-400/15 bg-sky-400/5 p-2 text-[10px] leading-relaxed text-sky-200/60">
            <span className="font-black uppercase tracking-widest text-sky-300/70">Reflection</span>{" "}
            {isTwin
              ? isMyTwin
                ? "This agent mirrors your natal chart — a digital twin of you."
                : "This agent mirrors another member's natal chart."
              : "This agent has its own nativity. Choose My nativity to make it your digital twin."}
          </div>

          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              generate.mutate();
            }}
          >
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setSourceMode("self");
                }}
                className={cn(
                  "rounded-lg border px-2 py-2 text-left transition-colors",
                  sourceMode === "self"
                    ? "border-sky-400/50 bg-sky-400/10 text-sky-100"
                    : "border-sky-400/15 bg-sky-400/5 text-sky-300/60 hover:border-sky-400/30 hover:text-sky-200",
                )}
              >
                <span className="block text-[11px] font-bold">Agent's own</span>
                <span className="block text-[9px] uppercase tracking-widest text-sky-300/50">Nativity</span>
              </button>
              <button
                type="button"
                disabled={!currentUserId}
                onClick={() => {
                  setSourceMode("human");
                  setUseNow(false);
                }}
                className={cn(
                  "rounded-lg border px-2 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-40",
                  sourceMode === "human"
                    ? "border-violet-400/50 bg-violet-400/10 text-violet-100"
                    : "border-sky-400/15 bg-sky-400/5 text-sky-300/60 hover:border-violet-400/30 hover:text-violet-200",
                )}
              >
                <span className="block text-[11px] font-bold">My nativity</span>
                <span className="block text-[9px] uppercase tracking-widest text-violet-300/50">Digital twin</span>
              </button>
            </div>

            {sourceMode === "human" && (
              <p className="rounded border border-violet-400/25 bg-violet-400/10 p-2 text-[10px] leading-relaxed text-violet-200">
                This mirrors your birth chart onto the agent and marks it as your digital twin. It replaces the
                agent's own nativity.
              </p>
            )}

            <label className="min-w-0 space-y-1">
              <span className="flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-sky-300/60">
                <Clock className="h-3 w-3" /> {sourceMode === "human" ? "Your birth date / time (UTC)" : "Birth date / time (UTC)"}
              </span>
              <Input
                type="datetime-local"
                value={birthDateTime}
                onChange={(e) => {
                  setBirthDateTime(e.target.value);
                  setUseNow(false);
                }}
                disabled={useNow}
                className={darkInputClass}
              />
            </label>

            <label className="min-w-0 space-y-1">
              <span className="flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-sky-300/60">
                <MapPin className="h-3 w-3" /> Place
              </span>
              <Input
                value={placeName}
                onChange={(e) => setPlaceName(e.target.value)}
                placeholder="New Delhi"
                className={darkInputClass}
              />
            </label>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="min-w-0 space-y-1">
                <span className="text-[10px] font-black uppercase tracking-widest text-sky-300/60">
                  Latitude
                </span>
                <Input
                  value={latitude}
                  onChange={(e) => {
                    setLatitude(e.target.value);
                    setUseNow(false);
                  }}
                  placeholder="28.6139"
                  className={`${darkInputClass} font-mono`}
                />
              </label>
              <label className="min-w-0 space-y-1">
                <span className="text-[10px] font-black uppercase tracking-widest text-sky-300/60">
                  Longitude
                </span>
                <Input
                  value={longitude}
                  onChange={(e) => {
                    setLongitude(e.target.value);
                    setUseNow(false);
                  }}
                  placeholder="77.2090"
                  className={`${darkInputClass} font-mono`}
                />
              </label>
            </div>

            <label className="min-w-0 space-y-1">
              <span className="text-[10px] font-black uppercase tracking-widest text-sky-300/60">System</span>
              <select
                value={coordinateSystem}
                onChange={(e) => setCoordinateSystem(e.target.value as "SIDEREAL" | "TROPICAL")}
                className="h-9 w-full rounded-md border border-sky-400/20 bg-sky-950/40 px-2 text-sm text-sky-50 outline-none focus:ring-2 focus:ring-sky-400/40"
              >
                <option value="SIDEREAL">Sidereal (Lahiri) — default</option>
                <option value="TROPICAL">Tropical</option>
              </select>
            </label>

            {sourceMode === "self" && (
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex cursor-pointer items-center gap-1.5 text-xs text-sky-200/80">
                  <input
                    type="checkbox"
                    checked={useNow}
                    onChange={(e) => setUseNow(e.target.checked)}
                    className="rounded accent-sky-500"
                  />
                  Use present moment
                </label>
                {useNow && (
                  <span className="text-[10px] text-sky-300/50">(birth time = now, place as above)</span>
                )}
              </div>
            )}

            {error && (
              <div className="rounded border border-red-400/30 bg-red-500/10 p-2 text-xs text-red-200">
                {error}
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <Button
                type="submit"
                size="sm"
                className="min-w-0 flex-1 bg-sky-500 text-slate-950 hover:bg-sky-400"
                disabled={generate.isPending}
              >
                {generate.isPending ? (
                  <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Telescope className="mr-1 h-3.5 w-3.5" />
                )}
                {sourceMode === "human" ? "Mirror my nativity" : soulFile ? "Regenerate soul" : "Generate soul"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="shrink-0 text-sky-200 hover:bg-sky-400/10 hover:text-sky-50"
                onClick={() => setOpen(false)}
                disabled={generate.isPending}
              >
                Cancel
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
