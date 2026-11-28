import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  Check,
  Search,
  Shield,
  ShieldCheck,
  UserRound,
  Users,
} from "lucide-react";
import { accessApi } from "@/api/access";
import { ApiError } from "@/api/client";
import { Button } from "@/components/ui/button";
import { useBreadcrumbs } from "@/context/BreadcrumbContext";
import { useCompany } from "@/context/CompanyContext";
import { useToast } from "@/context/ToastContext";
import { queryKeys } from "@/lib/queryKeys";
import { cn } from "@/lib/utils";
import { CompanyPatternIcon } from "@/components/CompanyPatternIcon";

function initials(value: string | null | undefined) {
  const text = value?.trim() || "U";
  const parts = text.split(/\s+/).filter(Boolean);
  if (parts.length > 1) return `${parts[0]?.[0] ?? ""}${parts[parts.length - 1]?.[0] ?? ""}`.toUpperCase();
  return text.slice(0, 2).toUpperCase();
}

function UserAvatar({
  image,
  label,
  className,
  active = false,
}: {
  image: string | null | undefined;
  label: string;
  className: string;
  active?: boolean;
}) {
  if (image) {
    return (
      <img
        src={image}
        alt=""
        referrerPolicy="no-referrer"
        className={cn("shrink-0 rounded-full border border-border object-cover", className)}
      />
    );
  }
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full border text-[11px] font-bold uppercase",
        active
          ? "border-primary/30 bg-primary/10 text-primary"
          : "border-border bg-muted/60 text-muted-foreground",
        className,
      )}
    >
      {initials(label)}
    </span>
  );
}

export function InstanceAccess() {
  const { companies, selectedCompany } = useCompany();
  const { setBreadcrumbs } = useBreadcrumbs();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [selectedCompanyIds, setSelectedCompanyIds] = useState<Set<string>>(new Set());
  const [initialCompanyIds, setInitialCompanyIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    setBreadcrumbs([
      { label: "Settings", href: "/company/settings" },
      { label: "Instance settings", href: "/company/settings/instance/general" },
      { label: "Access" },
    ]);
  }, [setBreadcrumbs]);

  const usersQuery = useQuery({
    queryKey: queryKeys.access.adminUsers(search),
    queryFn: () => accessApi.searchAdminUsers(search),
  });

  const selectedUser = useMemo(
    () => usersQuery.data?.find((user) => user.id === selectedUserId) ?? null,
    [selectedUserId, usersQuery.data],
  );
  const singleCompanyOnly = !(selectedUser?.isInstanceAdmin ?? false);

  const userAccessQuery = useQuery({
    queryKey: queryKeys.access.userCompanyAccess(selectedUserId ?? ""),
    queryFn: () => accessApi.getUserCompanyAccess(selectedUserId!),
    enabled: !!selectedUserId,
  });

  useEffect(() => {
    if (!selectedUserId && usersQuery.data?.[0]) {
      setSelectedUserId(usersQuery.data[0].id);
    }
  }, [selectedUserId, usersQuery.data]);

  useEffect(() => {
    if (!userAccessQuery.data) return;
    const next = new Set(
      userAccessQuery.data.companyAccess
        .filter((membership) => membership.status === "active")
        .map((membership) => membership.companyId),
    );
    setSelectedCompanyIds(next);
    setInitialCompanyIds(next);
  }, [userAccessQuery.data]);

  const updateCompanyAccessMutation = useMutation({
    mutationFn: () => accessApi.setUserCompanyAccess(selectedUserId!, [...selectedCompanyIds]),
    onSuccess: async () => {
      setInitialCompanyIds(new Set(selectedCompanyIds));
      await queryClient.invalidateQueries({ queryKey: queryKeys.access.userCompanyAccess(selectedUserId!) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.access.adminUsers(search) });
      pushToast({ title: "Company access updated", tone: "success" });
    },
  });

  const setAdminMutation = useMutation({
    mutationFn: async (makeAdmin: boolean) => {
      if (!selectedUserId) throw new Error("No user selected");
      if (makeAdmin) return accessApi.promoteInstanceAdmin(selectedUserId);
      return accessApi.demoteInstanceAdmin(selectedUserId);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.access.adminUsers(search) });
      if (selectedUserId) {
        await queryClient.invalidateQueries({ queryKey: queryKeys.access.userCompanyAccess(selectedUserId) });
      }
      pushToast({ title: "Instance role updated", tone: "success" });
    },
  });

  function toggleCompany(companyId: string) {
    setSelectedCompanyIds((current) => {
      const has = current.has(companyId);
      if (singleCompanyOnly) return has ? new Set() : new Set([companyId]);
      const next = new Set(current);
      if (has) next.delete(companyId);
      else next.add(companyId);
      return next;
    });
  }

  const dirty =
    selectedCompanyIds.size !== initialCompanyIds.size ||
    [...selectedCompanyIds].some((id) => !initialCompanyIds.has(id));

  const users = usersQuery.data ?? [];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-4">
        {selectedCompany ? (
          <CompanyPatternIcon
            companyName={selectedCompany.name}
            logoUrl={selectedCompany.logoUrl}
            brandColor={selectedCompany.brandColor}
            className="h-16 w-16 shrink-0 rounded-2xl border border-border shadow-sm"
          />
        ) : (
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-border bg-muted/50 text-muted-foreground">
            <Shield className="size-5" />
          </div>
        )}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-3xl font-black tracking-tight">Instance Access</h1>
            {selectedCompany ? (
              <span className="rounded-full border border-border bg-card px-2.5 py-0.5 text-[11px] font-black uppercase tracking-widest text-muted-foreground">
                {selectedCompany.name}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Search people, manage instance-admin roles, and control which customer company each
            account can open.
          </p>
        </div>
      </div>

      <div className="grid min-h-0 gap-4 lg:grid-cols-[minmax(280px,340px)_minmax(0,1fr)]">
        {/* People list */}
        <section className="flex max-h-[calc(100vh-13rem)] min-h-[420px] flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
          <div className="shrink-0 border-b border-border/70 p-3">
            <label className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                className="h-9 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-sm outline-none transition-colors placeholder:text-muted-foreground/70 focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search by name or email"
              />
            </label>
            <div className="mt-2 flex items-center justify-between px-0.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              <span>People</span>
              <span className="tabular-nums">{users.length}</span>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {usersQuery.isLoading ? (
              <div className="p-3 text-sm text-muted-foreground">Loading people…</div>
            ) : usersQuery.error ? (
              <div className="p-3 text-sm text-destructive">
                {usersQuery.error instanceof ApiError && usersQuery.error.status === 403
                  ? "Instance admin access is required to manage people."
                  : usersQuery.error instanceof Error
                    ? usersQuery.error.message
                    : "Failed to load people."}
              </div>
            ) : users.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-3 py-10 text-center text-sm text-muted-foreground">
                <Users className="size-5" />
                No people match that search.
              </div>
            ) : (
              <ul className="flex flex-col gap-1">
                {users.map((user) => {
                  const active = user.id === selectedUserId;
                  const label = user.name || user.email || user.id;
                  return (
                    <li key={user.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedUserId(user.id)}
                        className={cn(
                          "flex w-full items-center gap-3 rounded-xl border px-2.5 py-2 text-left transition-colors",
                          active
                            ? "border-primary/40 bg-primary/5"
                            : "border-transparent hover:border-border hover:bg-accent/40",
                        )}
                      >
                        <UserAvatar
                          image={user.image}
                          label={label}
                          active={active}
                          className="size-8 text-[11px]"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-semibold">{label}</span>
                            {user.isInstanceAdmin ? (
                              <ShieldCheck className="size-3.5 shrink-0 text-emerald-600" />
                            ) : null}
                          </span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {user.email || user.id}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1">
                          {user.companies.slice(0, 3).map((company) => (
                            <CompanyPatternIcon
                              key={company.id}
                              companyName={company.name}
                              logoUrl={company.logoUrl}
                              brandColor={company.brandColor}
                              className="h-5 w-5 rounded-md border border-border"
                            />
                          ))}
                          {user.companies.length > 3 ? (
                            <span
                              className="rounded-md bg-muted px-1 py-0.5 text-[10px] font-bold tabular-nums text-muted-foreground"
                              title={user.companies
                                .slice(3)
                                .map((company) => company.name)
                                .join(", ")}
                            >
                              +{user.companies.length - 3}
                            </span>
                          ) : null}
                          {user.companies.length === 0 ? (
                            <span
                              className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground"
                              title="No active company memberships"
                            >
                              0
                            </span>
                          ) : null}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        {/* Detail panel */}
        <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
          {!selectedUserId ? (
            <div className="flex h-full min-h-[420px] flex-col items-center justify-center gap-3 p-8 text-center">
              <div className="flex size-12 items-center justify-center rounded-2xl border border-border bg-muted/40 text-muted-foreground">
                <UserRound className="size-6" />
              </div>
              <div>
                <p className="text-sm font-semibold">Select a person</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Pick someone on the left to see their role and company access.
                </p>
              </div>
            </div>
          ) : userAccessQuery.isLoading ? (
            <div className="p-6 text-sm text-muted-foreground">Loading access…</div>
          ) : userAccessQuery.error ? (
            <div className="p-6 text-sm text-destructive">
              {userAccessQuery.error instanceof Error ? userAccessQuery.error.message : "Failed to load access."}
            </div>
          ) : (
            <div className="flex flex-col">
              {/* Identity + admin role */}
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/70 p-5">
                <div className="flex items-center gap-3">
                  <UserAvatar
                    image={selectedUser?.image}
                    label={selectedUser?.name || selectedUser?.email || selectedUserId}
                    className="size-11 text-sm"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="truncate text-lg font-bold">
                        {selectedUser?.name || selectedUser?.email || selectedUserId}
                      </h2>
                      {selectedUser?.isInstanceAdmin ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                          <ShieldCheck className="size-3" />
                          Instance admin
                        </span>
                      ) : null}
                    </div>
                    <p className="truncate text-sm text-muted-foreground">
                      {selectedUser?.email || selectedUserId}
                    </p>
                  </div>
                </div>
                <Button
                  variant={selectedUser?.isInstanceAdmin ? "outline" : "default"}
                  size="sm"
                  onClick={() => setAdminMutation.mutate(!(selectedUser?.isInstanceAdmin ?? false))}
                  disabled={setAdminMutation.isPending}
                >
                  {selectedUser?.isInstanceAdmin ? "Remove instance admin" : "Promote to instance admin"}
                </Button>
              </div>

              {/* Company access */}
              <div className="border-b border-border/70 p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold">Company access</h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {singleCompanyOnly
                        ? "Customer accounts belong to one company. Selecting another moves them."
                        : "Instance admins can belong to every company. Toggle to grant or revoke."}
                    </p>
                  </div>
                  <span className="text-xs font-semibold tabular-nums text-muted-foreground">
                    {selectedCompanyIds.size} of {companies.length}
                  </span>
                </div>

                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {companies.map((company) => {
                    const checked = selectedCompanyIds.has(company.id);
                    return (
                      <button
                        key={company.id}
                        type="button"
                        onClick={() => toggleCompany(company.id)}
                        aria-pressed={checked}
                        className={cn(
                          "flex items-center gap-3 rounded-xl border p-3 text-left transition-all",
                          checked
                            ? "border-primary/50 bg-primary/5 ring-1 ring-primary/20"
                            : "border-border hover:border-primary/30 hover:bg-accent/40",
                        )}
                      >
                        <span className="relative flex size-8 shrink-0 items-center justify-center">
                          <CompanyPatternIcon
                            companyName={company.name}
                            logoUrl={company.logoUrl}
                            brandColor={company.brandColor}
                            className="h-8 w-8 rounded-lg border border-border"
                          />
                          {checked ? (
                            <span className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm">
                              <Check className="size-2.5" />
                            </span>
                          ) : null}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{company.name}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {company.issuePrefix}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-4 flex items-center justify-between gap-3">
                  <span className="text-xs text-muted-foreground">
                    {dirty ? "Unsaved changes" : "No changes"}
                  </span>
                  <Button
                    onClick={() => updateCompanyAccessMutation.mutate()}
                    disabled={updateCompanyAccessMutation.isPending || !dirty}
                  >
                    {updateCompanyAccessMutation.isPending ? "Saving…" : "Save access"}
                  </Button>
                </div>
              </div>

              {/* Current memberships */}
              <div className="p-5">
                <h3 className="text-sm font-semibold">Current memberships</h3>
                {(userAccessQuery.data?.companyAccess ?? []).length === 0 ? (
                  <p className="mt-2 text-sm text-muted-foreground">No company memberships yet.</p>
                ) : (
                  <ul className="mt-3 flex flex-col gap-1.5">
                    {(userAccessQuery.data?.companyAccess ?? []).map((membership) => (
                      <li
                        key={membership.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-background/40 px-3 py-2"
                      >
                        {(() => {
                          const company = companies.find((entry) => entry.id === membership.companyId);
                          return (
                            <CompanyPatternIcon
                              companyName={company?.name ?? membership.companyName ?? membership.companyId}
                              logoUrl={company?.logoUrl}
                              brandColor={company?.brandColor}
                              className="h-8 w-8 shrink-0 rounded-lg border border-border"
                            />
                          );
                        })()}
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium">
                            {membership.companyName || membership.companyId}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {membership.membershipRole || "unset"} · {membership.status}
                          </div>
                        </div>
                        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                          {new Date(membership.updatedAt).toLocaleDateString()}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
