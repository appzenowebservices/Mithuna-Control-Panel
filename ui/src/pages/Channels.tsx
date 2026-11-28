import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronDown,
  Hash,
  HelpCircle,
  Info,
  LayoutGrid,
  LockKeyhole,
  Mail,
  MessageCircle,
  MessageSquare,
  MessagesSquare,
  PowerOff,
  RadioTower,
  RefreshCw,
  Search,
  Send,
  Server,
  Signal,
  Smartphone,
  Users,
  Webhook,
  X,
  type LucideIcon,
} from "lucide-react";
import { useCompany } from "@/context/CompanyContext";
import { useBreadcrumbs } from "@/context/BreadcrumbContext";
import { channelsApi, type ChannelEntry, type ChannelsPlatform } from "@/api/channels";
import { queryKeys } from "@/lib/queryKeys";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs } from "@/components/ui/tabs";
import { CopyText } from "@/components/CopyText";
import { PageTabBar } from "@/components/PageTabBar";
import {
  CountBadge,
  GlassCard,
  IconChip,
  PageHeader,
  SectionHeader,
} from "@/components/design-system";

type StatusFilter = "all" | "connected" | "not_configured" | "disabled";

const CHANNEL_GROUPS: Array<{ title: string; platforms: string[] }> = [
  {
    title: "Architectural Backbone",
    platforms: ["api_server", "webhook"],
  },
  {
    title: "Human-in-the-Loop & Consumer Surfaces",
    platforms: ["telegram", "whatsapp_cloud"],
  },
  {
    title: "B2B & Team Collaboration",
    platforms: ["slack", "discord"],
  },
  {
    title: "Asynchronous & Fallback",
    platforms: ["email"],
  },
];

const ALLOWED_PLATFORM_NAMES = new Set(CHANNEL_GROUPS.flatMap((group) => group.platforms));

const STATUS_META: Record<
  ChannelsPlatform["status"],
  { label: string; chip: string; icon: LucideIcon }
> = {
  connected: {
    label: "Connected",
    chip: "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    icon: CheckCircle2,
  },
  not_configured: {
    label: "Needs setup",
    chip: "border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300",
    icon: AlertTriangle,
  },
  disabled: {
    label: "Disabled",
    chip: "border-zinc-500/25 bg-zinc-500/10 text-zinc-600 dark:text-zinc-300",
    icon: PowerOff,
  },
  unknown: {
    label: "Unknown",
    chip: "border-slate-500/25 bg-slate-500/10 text-slate-600 dark:text-slate-300",
    icon: HelpCircle,
  },
};

const PLATFORM_VISUALS: Record<string, { icon: LucideIcon; tone: string }> = {
  telegram: { icon: Send, tone: "border-sky-500/25 bg-sky-500/10 text-sky-600 dark:text-sky-400" },
  discord: { icon: MessagesSquare, tone: "border-indigo-500/25 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400" },
  slack: { icon: Hash, tone: "border-fuchsia-500/25 bg-fuchsia-500/10 text-fuchsia-600 dark:text-fuchsia-400" },
  whatsapp: { icon: MessageCircle, tone: "border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" },
  whatsapp_cloud: { icon: MessageCircle, tone: "border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" },
  signal: { icon: Signal, tone: "border-blue-500/25 bg-blue-500/10 text-blue-600 dark:text-blue-400" },
  matrix: { icon: LayoutGrid, tone: "border-violet-500/25 bg-violet-500/10 text-violet-600 dark:text-violet-400" },
  mattermost: { icon: MessagesSquare, tone: "border-blue-500/25 bg-blue-500/10 text-blue-600 dark:text-blue-400" },
  email: { icon: Mail, tone: "border-amber-500/25 bg-amber-500/10 text-amber-600 dark:text-amber-400" },
  sms: { icon: Smartphone, tone: "border-teal-500/25 bg-teal-500/10 text-teal-600 dark:text-teal-400" },
  imessage: { icon: MessageCircle, tone: "border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" },
  teams: { icon: Users, tone: "border-blue-500/25 bg-blue-500/10 text-blue-600 dark:text-blue-400" },
  google_chat: { icon: MessageSquare, tone: "border-green-500/25 bg-green-500/10 text-green-600 dark:text-green-400" },
  feishu: { icon: MessagesSquare, tone: "border-cyan-500/25 bg-cyan-500/10 text-cyan-600 dark:text-cyan-400" },
  wecom: { icon: MessageCircle, tone: "border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" },
  dingtalk: { icon: Send, tone: "border-orange-500/25 bg-orange-500/10 text-orange-600 dark:text-orange-400" },
  qqbot: { icon: MessageCircle, tone: "border-sky-500/25 bg-sky-500/10 text-sky-600 dark:text-sky-400" },
  webhook: { icon: Webhook, tone: "border-slate-500/25 bg-slate-500/10 text-slate-600 dark:text-slate-300" },
  api_server: { icon: Server, tone: "border-zinc-500/25 bg-zinc-500/10 text-zinc-600 dark:text-zinc-300" },
  irc: { icon: Hash, tone: "border-stone-500/25 bg-stone-500/10 text-stone-600 dark:text-stone-300" },
};

const DEFAULT_VISUAL = {
  icon: MessageSquare,
  tone: "border-primary/25 bg-primary/10 text-primary",
};

function platformVisual(name: string) {
  return PLATFORM_VISUALS[name] ?? DEFAULT_VISUAL;
}

function StatusPill({ status }: { status: ChannelsPlatform["status"] }) {
  const meta = STATUS_META[status] ?? STATUS_META.unknown;
  const Icon = meta.icon;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-wider",
        meta.chip,
      )}
    >
      <Icon className="h-3 w-3" aria-hidden />
      {meta.label}
    </span>
  );
}

function ChannelChip({ channel, index }: { channel: ChannelEntry; index: number }) {
  const name = String(channel.name ?? channel.id);
  const id = String(channel.id);
  return (
    <div
      key={`${id}-${index}`}
      className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-border/50 bg-background/60 px-3 py-2"
    >
      <span className="flex min-w-0 items-center gap-2">
        <Hash className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70" aria-hidden />
        <span className="truncate text-xs font-semibold text-foreground" title={name}>
          {name}
        </span>
      </span>
      <CopyText
        text={id}
        ariaLabel={`Copy channel id ${id}`}
        className="max-w-[110px] truncate text-left font-mono text-[10px] text-muted-foreground hover:text-foreground"
        title="Copy channel id"
      >
        <span className="truncate">{id}</span>
      </CopyText>
    </div>
  );
}

function PlatformCard({
  platform,
  open,
  onToggle,
}: {
  platform: ChannelsPlatform;
  open: boolean;
  onToggle: () => void;
}) {
  const visual = platformVisual(platform.name);
  const Icon = visual.icon;
  const channels = platform.channels ?? [];

  return (
    <GlassCard className="flex h-[240px] flex-col overflow-hidden p-0" interactive>
      <div className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <div
              className={cn(
                "flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border-2 shadow-inner",
                visual.tone,
              )}
              aria-hidden
            >
              <Icon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-base font-black tracking-tight text-foreground">
                {platform.label}
              </h3>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-[9px] normal-case tracking-normal">
                  {platform.name}
                </span>
                <span>{platform.source === "builtin" ? "Built-in" : "Plugin"}</span>
              </div>
            </div>
          </div>
          <StatusPill status={platform.status} />
        </div>

        <p className="mt-3 text-xs text-muted-foreground">
          {platform.channelCount} channel{platform.channelCount === 1 ? "" : "s"}
          {platform.enabled === false ? (
            <>
              <span className="mx-1.5 text-border">·</span>
              Disabled in gateway
            </>
          ) : null}
        </p>
      </div>

      <div className="min-h-0 flex-1 border-t border-border/50 bg-background/20">
        {open ? (
          <div className="h-full overflow-y-auto p-3">
            {channels.length > 0 ? (
              <div className="space-y-1.5 pr-0.5">
                {channels.map((channel, index) => (
                  <ChannelChip key={`${channel.id}-${index}`} channel={channel} index={index} />
                ))}
              </div>
            ) : (
              <div className="flex h-full flex-col items-center justify-center px-4 text-center">
                <MessageSquare className="h-4 w-4 text-muted-foreground/50" aria-hidden />
                <p className="mt-1.5 text-[11px] font-semibold text-muted-foreground">
                  No channels discovered yet
                </p>
                <p className="mt-0.5 max-w-[220px] text-[10px] leading-relaxed text-muted-foreground/80">
                  Send one message through this platform, then refresh.
                </p>
              </div>
            )}
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center px-4 text-center">
            <Hash className="h-4 w-4 text-muted-foreground/40" aria-hidden />
            <p className="mt-1.5 text-[11px] font-semibold text-muted-foreground">
              {platform.channelCount} channel{platform.channelCount === 1 ? "" : "s"} indexed
            </p>
            <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground/80">
              Expand to inspect and copy IDs
            </p>
          </div>
        )}
      </div>

      <div className="border-t border-border/60 px-4 py-2.5">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl text-left text-xs font-bold text-muted-foreground transition-colors hover:text-foreground"
        >
          <span>{open ? "Hide channels" : `Show channels (${platform.channelCount})`}</span>
          <ChevronDown
            className={cn("h-4 w-4 shrink-0 transition-transform duration-200", open && "rotate-180")}
            aria-hidden
          />
        </button>
      </div>
    </GlassCard>
  );
}

function ChannelsSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-[68px] w-full rounded-3xl" />
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-[190px] w-full rounded-3xl" />
        ))}
      </div>
    </div>
  );
}

export function Channels() {
  const { selectedCompanyId, selectedCompany } = useCompany();
  const { setBreadcrumbs } = useBreadcrumbs();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    setBreadcrumbs([{ label: "Channels" }]);
  }, [setBreadcrumbs]);

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: queryKeys.channels.list(selectedCompanyId ?? ""),
    queryFn: () => channelsApi.list(selectedCompanyId!),
    enabled: !!selectedCompanyId,
  });

  const catalog = useMemo(
    () => (data?.platforms ?? []).filter((p) => ALLOWED_PLATFORM_NAMES.has(p.name)),
    [data],
  );

  const { groups, shownCount } = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const matches = (p: ChannelsPlatform) => {
      if (filter !== "all" && p.status !== filter) return false;
      if (!needle) return true;
      return (
        p.name.toLowerCase().includes(needle) ||
        p.label.toLowerCase().includes(needle) ||
        (p.channels ?? []).some(
          (c) =>
            String(c.name ?? "").toLowerCase().includes(needle) ||
            String(c.id).toLowerCase().includes(needle),
        )
      );
    };

    const byName = new Map(catalog.map((p) => [p.name, p]));
    const nextGroups = CHANNEL_GROUPS.map((group) => ({
      title: group.title,
      items: group.platforms.flatMap((name) => {
        const platform = byName.get(name);
        return platform && matches(platform) ? [platform] : [];
      }),
    })).filter((group) => group.items.length > 0);

    return {
      groups: nextGroups,
      shownCount: nextGroups.reduce((sum, group) => sum + group.items.length, 0),
    };
  }, [catalog, q, filter]);

  const counts = useMemo(() => {
    return {
      all: catalog.length,
      connected: catalog.filter((p) => p.status === "connected").length,
      not_configured: catalog.filter((p) => p.status === "not_configured").length,
      disabled: catalog.filter((p) => p.status === "disabled").length,
    };
  }, [catalog]);

  if (!selectedCompanyId) {
    return (
      <div className="max-w-6xl space-y-6 pb-16">
        <PageHeader
          icon={RadioTower}
          title="Channels"
          description="Messaging platforms reachable by your agents."
        />
        <GlassCard className="flex flex-col items-center justify-center gap-3 border-dashed px-6 py-16 text-center">
          <IconChip icon={Building2} size="md" />
          <p className="text-sm font-bold text-foreground">No company selected</p>
          <p className="max-w-md text-sm text-muted-foreground">
            Select a company from the switcher to view its messaging channels.
          </p>
        </GlassCard>
      </div>
    );
  }

  return (
    <div className="flex max-w-6xl flex-col gap-5 pb-2 md:h-full">
      <PageHeader
        className="shrink-0"
        icon={RadioTower}
        title="Channels"
        description={
          <>
            Messaging surfaces reachable by{" "}
            <span className="font-semibold text-foreground">
              {selectedCompany?.name ?? "this company"}
            </span>{" "}
            agents.
          </>
        }
        actions={
          <>
            <Badge
              variant="outline"
              className="hidden h-9 items-center gap-1.5 rounded-xl px-3 font-bold sm:inline-flex"
            >
              <LockKeyhole className="h-3.5 w-3.5" />
              Read-only
            </Badge>
            <Button
              variant="outline"
              onClick={() => refetch()}
              disabled={isFetching}
              className="h-10 cursor-pointer rounded-xl px-4 font-bold shadow-xs"
            >
              <RefreshCw className={cn("h-4 w-4", isFetching && "animate-spin")} />
              Refresh
            </Button>
          </>
        }
      />

      {isLoading ? (
        <div className="md:min-h-0 md:flex-1 md:overflow-y-auto">
          <ChannelsSkeleton />
        </div>
      ) : error ? (
        <div className="md:min-h-0 md:flex-1 md:overflow-y-auto">
          <GlassCard className="flex flex-col items-center justify-center gap-3 border-destructive/40 px-6 py-14 text-center">
            <IconChip icon={AlertTriangle} size="md" className="text-destructive" />
            <p className="text-sm font-bold text-foreground">Could not load channels</p>
            <p className="max-w-md text-sm text-muted-foreground">{(error as Error).message}</p>
            <Button
              variant="outline"
              className="mt-1 rounded-xl px-4 font-bold"
              onClick={() => refetch()}
            >
              <RefreshCw className="h-4 w-4" />
              Try again
            </Button>
          </GlassCard>
        </div>
      ) : (
        <>
          <GlassCard className="sticky top-0 z-20 flex shrink-0 flex-col gap-3 p-3 shadow-md sm:flex-row sm:items-center sm:justify-between sm:p-4">
            <div className="relative min-w-0 flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search platforms or channels"
                aria-label="Search platforms or channels"
                className="h-10 rounded-xl border-border/70 bg-background/60 pl-9 pr-9 shadow-xs"
              />
              {q ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setQ("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>

            <div className="flex items-center justify-between gap-3 sm:justify-end">
              <Tabs value={filter} onValueChange={(v) => setFilter(v as StatusFilter)}>
                <PageTabBar
                  align="start"
                  value={filter}
                  onValueChange={(v) => setFilter(v as StatusFilter)}
                  items={[
                    {
                      value: "all",
                      label: (
                        <span className="flex items-center gap-1.5">
                          All
                          <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-black tabular-nums text-muted-foreground">
                            {counts.all}
                          </span>
                        </span>
                      ),
                    },
                    {
                      value: "connected",
                      label: (
                        <span className="flex items-center gap-1.5">
                          Connected
                          <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-black tabular-nums text-emerald-700 dark:text-emerald-300">
                            {counts.connected}
                          </span>
                        </span>
                      ),
                    },
                    {
                      value: "not_configured",
                      label: (
                        <span className="flex items-center gap-1.5">
                          Needs setup
                          <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-black tabular-nums text-amber-700 dark:text-amber-300">
                            {counts.not_configured}
                          </span>
                        </span>
                      ),
                    },
                    {
                      value: "disabled",
                      label: (
                        <span className="flex items-center gap-1.5">
                          Disabled
                          <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-black tabular-nums text-muted-foreground">
                            {counts.disabled}
                          </span>
                        </span>
                      ),
                    },
                  ]}
                />
              </Tabs>
              <CountBadge className="hidden shrink-0 px-3 py-1 sm:inline-flex">
                {shownCount} shown
              </CountBadge>
            </div>
          </GlassCard>

          <div className="md:min-h-0 md:flex-1 md:overflow-y-auto md:pr-1">
            {shownCount === 0 ? (
            <GlassCard className="flex flex-col items-center justify-center gap-3 border-dashed px-6 py-16 text-center">
              <IconChip icon={counts.all === 0 ? RadioTower : Search} size="md" />
              <p className="text-sm font-bold text-foreground">
                {counts.all === 0 ? "No supported platforms available" : "No matching platforms"}
              </p>
              <p className="max-w-md text-sm text-muted-foreground">
                {counts.all === 0
                  ? "None of the supported channel platforms were returned by the Hermes gateway. Check the gateway directory, then refresh."
                  : "No platforms match the current filter or search."}
              </p>
              {counts.all > 0 ? (
                <Button
                  variant="outline"
                  className="mt-1 rounded-xl px-4 font-bold"
                  onClick={() => {
                    setQ("");
                    setFilter("all");
                  }}
                >
                  <X className="h-4 w-4" />
                  Clear filters
                </Button>
              ) : null}
            </GlassCard>
          ) : (
            <div className="space-y-8">
              {groups.map((group) => (
                <section key={group.title} className="space-y-3">
                  <SectionHeader
                    title={group.title}
                    count={group.items.length}
                    countLabel="platform"
                  />
                  <div className="grid items-start gap-5 md:grid-cols-2 xl:grid-cols-3">
                    {group.items.map((platform) => (
                      <PlatformCard
                        key={platform.name}
                        platform={platform}
                        open={expanded === platform.name}
                        onToggle={() =>
                          setExpanded((current) =>
                            current === platform.name ? null : platform.name,
                          )
                        }
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}

            <p className="mt-4 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
              Read-only mirror of the Hermes gateway channel directory. Platform setup lives in
              Hermes.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
