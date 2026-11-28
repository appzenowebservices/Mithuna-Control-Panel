import { useState } from "react";
import { Navigate, Outlet, useLocation, useNavigate } from "@/lib/router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, CheckCircle2, LogOut, RefreshCw, Search, UserRoundX } from "lucide-react";
import { accessApi } from "@/api/access";
import { ApiError } from "@/api/client";
import { authApi } from "@/api/auth";
import { companiesApi } from "@/api/companies";
import { healthApi } from "@/api/health";
import { queryKeys } from "@/lib/queryKeys";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BootstrapPendingPage } from "@/components/BootstrapPendingPage";
import { LoadingScreen } from "@/components/LoadingScreen";
import { LandingPage } from "@/pages/Landing";

type JoinLookupCompany = Awaited<ReturnType<typeof companiesApi.lookup>>[number];

function NoBoardAccessPage({
  email,
  signingOut,
  companyName,
  creating,
  createError,
  pendingMessage,
  onCompanyNameChange,
  onCreateCompany,
  onPending,
  onRefresh,
  onSignOut,
}: {
  email?: string | null;
  signingOut: boolean;
  companyName: string;
  creating: boolean;
  createError: string | null;
  pendingMessage: string | null;
  onCompanyNameChange: (value: string) => void;
  onCreateCompany: () => void;
  onPending: (message: string) => void;
  onRefresh: () => void;
  onSignOut: () => void;
}) {
  const [joinPrefix, setJoinPrefix] = useState("");
  const [joinResults, setJoinResults] = useState<JoinLookupCompany[]>([]);
  const [joinCompanyId, setJoinCompanyId] = useState("");
  const [joinTeamId, setJoinTeamId] = useState("");
  const [joinError, setJoinError] = useState<string | null>(null);
  const [lookedUp, setLookedUp] = useState(false);

  const lookupMutation = useMutation({
    mutationFn: () => companiesApi.lookup(joinPrefix.trim()),
    onSuccess: (results) => {
      setLookedUp(true);
      setJoinResults(results);
      setJoinError(null);
      const first = results[0];
      setJoinCompanyId(first?.id ?? "");
      setJoinTeamId(first?.teams[0]?.id ?? "");
    },
    onError: (err: Error) => setJoinError(err.message),
  });

  const joinMutation = useMutation({
    mutationFn: () =>
      companiesApi.requestJoin({
        companyId: joinCompanyId,
        teamId: joinTeamId || null,
      }),
    onSuccess: (result) => {
      onPending(
        `Your request to join ${result.companyName}${result.teamName ? ` (${result.teamName})` : ""} is pending approval.`,
      );
    },
    onError: (err: Error) => setJoinError(err.message),
  });

  const selectedCompany = joinResults.find((company) => company.id === joinCompanyId);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-8">
      <div className="w-full max-w-lg rounded-xl border border-border bg-card p-6 shadow-sm">
        <div className="flex size-10 items-center justify-center rounded-lg border border-border bg-muted/50 text-muted-foreground">
          {pendingMessage ? <CheckCircle2 className="size-5" /> : <UserRoundX className="size-5" />}
        </div>
        <h1 className="mt-4 text-lg font-semibold">
          {pendingMessage ? "Request pending" : "Create or join a company"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {pendingMessage ? (
            pendingMessage
          ) : email ? (
            <>
              You are signed in as{" "}
              <span className="font-medium text-foreground">{email}</span>, but this
              account is not part of any company on this instance.
            </>
          ) : (
            "This account is signed in, but it does not have an active company membership or instance-admin access on this instance."
          )}
        </p>

        {pendingMessage ? null : (
          <>
            <div className="mt-5 rounded-lg border border-border bg-background p-4">
              <div className="flex items-center gap-2 text-sm font-medium">
                <Search className="size-4 text-muted-foreground" />
                Join an existing company
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Enter the company short code (for example <span className="font-mono">KAL</span>),
                choose a department, and request access.
              </p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <Input
                  value={joinPrefix}
                  onChange={(event) => {
                    setJoinPrefix(event.target.value);
                    setJoinError(null);
                    setLookedUp(false);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && joinPrefix.trim() && !lookupMutation.isPending) {
                      lookupMutation.mutate();
                    }
                  }}
                  placeholder="Company code (KAL)"
                  aria-label="Company code"
                  disabled={lookupMutation.isPending || joinMutation.isPending}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => lookupMutation.mutate()}
                  disabled={lookupMutation.isPending || !joinPrefix.trim()}
                  className="shrink-0"
                >
                  {lookupMutation.isPending ? "Searching..." : "Find"}
                </Button>
              </div>

              {lookedUp && joinResults.length === 0 ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  No active company found for that code.
                </p>
              ) : null}

              {selectedCompany ? (
                <div className="mt-3 space-y-2 rounded-lg border border-border bg-card p-3">
                  <div className="flex items-center gap-2 text-sm font-medium">
                    <Building2 className="size-4 text-muted-foreground" />
                    {selectedCompany.name}
                    <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">
                      {selectedCompany.issuePrefix}
                    </span>
                  </div>
                  {joinResults.length > 1 ? (
                    <select
                      value={joinCompanyId}
                      onChange={(event) => {
                        const company = joinResults.find((row) => row.id === event.target.value);
                        setJoinCompanyId(event.target.value);
                        setJoinTeamId(company?.teams[0]?.id ?? "");
                      }}
                      className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                      aria-label="Company"
                    >
                      {joinResults.map((company) => (
                        <option key={company.id} value={company.id}>
                          {company.name} ({company.issuePrefix})
                        </option>
                      ))}
                    </select>
                  ) : null}
                  <select
                    value={joinTeamId}
                    onChange={(event) => setJoinTeamId(event.target.value)}
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                    aria-label="Department"
                  >
                    <option value="">No department</option>
                    {selectedCompany.teams.map((team) => (
                      <option key={team.id} value={team.id}>
                        {team.name}
                      </option>
                    ))}
                  </select>
                  <Button
                    type="button"
                    className="w-full"
                    onClick={() => joinMutation.mutate()}
                    disabled={joinMutation.isPending}
                  >
                    {joinMutation.isPending ? "Requesting..." : "Request to join"}
                  </Button>
                </div>
              ) : null}

              {joinError ? (
                <p role="alert" className="mt-2 text-xs text-destructive">
                  {joinError}
                </p>
              ) : null}
            </div>

            <div className="mt-4 rounded-lg border border-border bg-background p-4">
              <p className="text-sm font-medium">Create your own company</p>
              <p className="mt-1 text-xs text-muted-foreground">
                New here? Request a new workspace; an admin will approve it.
              </p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <Input
                  value={companyName}
                  onChange={(event) => onCompanyNameChange(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && companyName.trim() && !creating) {
                      onCreateCompany();
                    }
                  }}
                  placeholder="Company name"
                  aria-label="Company name"
                  disabled={creating}
                />
                <Button
                  type="button"
                  onClick={onCreateCompany}
                  disabled={creating || !companyName.trim()}
                  className="shrink-0"
                >
                  {creating ? "Requesting..." : "Request company"}
                </Button>
              </div>
              {createError ? (
                <p role="alert" className="mt-2 text-xs text-destructive">
                  {createError}
                </p>
              ) : null}
            </div>
          </>
        )}

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <Button variant="outline" className="sm:flex-1" onClick={onRefresh} disabled={signingOut || creating}>
            <RefreshCw className="size-4" />
            Refresh access
          </Button>
          <Button className="sm:flex-1" onClick={onSignOut} disabled={signingOut || creating}>
            <LogOut className="size-4" />
            {signingOut ? "Signing out..." : "Sign out"}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function CloudAccessGate() {
  const location = useLocation();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [companyName, setCompanyName] = useState("");
  const [pendingMessage, setPendingMessage] = useState<string | null>(null);
  const healthQuery = useQuery({
    queryKey: queryKeys.health,
    queryFn: () => healthApi.get(),
    retry: false,
    refetchInterval: (query) => {
      const data = query.state.data as
        | { deploymentMode?: "local_trusted" | "authenticated"; bootstrapStatus?: "ready" | "bootstrap_pending" }
        | undefined;
      return data?.deploymentMode === "authenticated" && data.bootstrapStatus === "bootstrap_pending"
        ? 2000
        : false;
    },
    refetchIntervalInBackground: true,
  });

  const isAuthenticatedMode = healthQuery.data?.deploymentMode === "authenticated";
  const isBootstrapPending = isAuthenticatedMode && healthQuery.data?.bootstrapStatus === "bootstrap_pending";
  const sessionQuery = useQuery({
    queryKey: queryKeys.auth.session,
    queryFn: () => authApi.getSession(),
    enabled: isAuthenticatedMode,
    retry: false,
  });

  const boardAccessQuery = useQuery({
    queryKey: queryKeys.access.currentBoardAccess,
    queryFn: () => accessApi.getCurrentBoardAccess(),
    enabled: isAuthenticatedMode && !isBootstrapPending && !!sessionQuery.data,
    retry: false,
  });
  const claimMutation = useMutation({
    mutationFn: () => accessApi.claimBootstrapAdmin(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.auth.session });
      await queryClient.invalidateQueries({ queryKey: queryKeys.health });
      await queryClient.invalidateQueries({ queryKey: queryKeys.companies.all });
      await queryClient.invalidateQueries({ queryKey: queryKeys.companies.stats });
      await queryClient.invalidateQueries({ queryKey: queryKeys.access.currentBoardAccess });
    },
  });

  const signOutMutation = useMutation({
    mutationFn: () => authApi.signOut(),
    onSuccess: () => {
      queryClient.setQueryData(queryKeys.auth.session, null);
      navigate("/auth", { replace: true });
    },
  });

  const selfServeMutation = useMutation({
    mutationFn: () => companiesApi.selfServe({ name: companyName.trim() }),
    onSuccess: async () => {
      setPendingMessage(
        "Your company request is pending admin approval. Refresh access after an admin approves it.",
      );
      await queryClient.invalidateQueries({ queryKey: queryKeys.access.currentBoardAccess });
      await queryClient.invalidateQueries({ queryKey: queryKeys.companies.all });
      await queryClient.invalidateQueries({ queryKey: queryKeys.companies.stats });
    },
  });
  const createError =
    selfServeMutation.error instanceof ApiError
      ? selfServeMutation.error.message
      : selfServeMutation.error instanceof Error
        ? selfServeMutation.error.message
        : null;

  const refreshBoardAccess = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.auth.session });
    void queryClient.invalidateQueries({ queryKey: queryKeys.access.currentBoardAccess });
    void queryClient.invalidateQueries({ queryKey: queryKeys.companies.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.companies.stats });
  };

  if (
    healthQuery.isLoading ||
    (isAuthenticatedMode && sessionQuery.isLoading) ||
    (isAuthenticatedMode && !isBootstrapPending && !!sessionQuery.data && boardAccessQuery.isLoading)
  ) {
    return <LoadingScreen />;
  }

  if (healthQuery.error || boardAccessQuery.error) {
    return (
      <div className="mx-auto max-w-xl py-10 text-sm text-destructive">
        {healthQuery.error instanceof Error
          ? healthQuery.error.message
          : boardAccessQuery.error instanceof Error
            ? boardAccessQuery.error.message
            : "Failed to load app state"}
      </div>
    );
  }

  if (isBootstrapPending) {
    const health = healthQuery.data;
    if (!health) {
      return <LoadingScreen />;
    }
    const claimError = claimMutation.error instanceof ApiError
      ? { status: claimMutation.error.status, message: claimMutation.error.message }
      : claimMutation.error instanceof Error
        ? { message: claimMutation.error.message }
        : null;
    return (
      <BootstrapPendingPage
        claimAvailable={health.deploymentExposure === "private"}
        hasActiveInvite={health.bootstrapInviteActive}
        session={sessionQuery.data}
        claimState={claimMutation.isSuccess ? "success" : claimMutation.isPending ? "claiming" : "idle"}
        claimError={claimError}
        onClaim={() => claimMutation.mutate()}
      />
    );
  }

  if (isAuthenticatedMode && !sessionQuery.data) {
    // Root is a public landing page; every other route requires signing in.
    if (location.pathname === "/") {
      return <LandingPage />;
    }
    const next = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/auth?next=${next}`} replace />;
  }

  if (
    isAuthenticatedMode &&
    sessionQuery.data &&
    !boardAccessQuery.data?.isInstanceAdmin &&
    (boardAccessQuery.data?.companyIds.length ?? 0) === 0
  ) {
    return (
      <NoBoardAccessPage
        email={sessionQuery.data.user?.email}
        signingOut={signOutMutation.isPending}
        companyName={companyName}
        creating={selfServeMutation.isPending}
        createError={createError}
        pendingMessage={pendingMessage}
        onCompanyNameChange={setCompanyName}
        onCreateCompany={() => selfServeMutation.mutate()}
        onPending={setPendingMessage}
        onRefresh={refreshBoardAccess}
        onSignOut={() => signOutMutation.mutate()}
      />
    );
  }

  return <Outlet />;
}
