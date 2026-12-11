import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Agent, Project } from "@paperclipai/shared";
import { Trash2, UserPlus } from "lucide-react";
import { projectsApi } from "../api/projects";
import { teamsApi } from "../api/teams";
import { useToastActions } from "../context/ToastContext";
import { AgentAvatar } from "./AgentAvatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { GlassCard, MetaPill } from "./design-system";

export function ProjectPeoplePanel({
  project,
  companyId,
}: {
  project: Project;
  companyId: string;
}) {
  const queryClient = useQueryClient();
  const { pushToast } = useToastActions();
  const [email, setEmail] = useState("");
  const [agentId, setAgentId] = useState("");

  const peopleQuery = useQuery({
    queryKey: ["project-people", companyId, project.id],
    queryFn: () => projectsApi.listPeople(project.id, companyId),
  });

  const { data: teamAgents = [] } = useQuery({
    queryKey: ["teams", companyId, project.teamId, "agents"],
    queryFn: () => teamsApi.listAgents(companyId, project.teamId!),
    enabled: Boolean(project.teamId),
  });

  const invalidate = () =>
    queryClient.invalidateQueries({
      queryKey: ["project-people", companyId, project.id],
    });

  const addPerson = useMutation({
    mutationFn: () =>
      projectsApi.addPerson(
        project.id,
        {
          email: email.trim(),
          agentIds: agentId ? [agentId] : [],
        },
        companyId,
      ),
    onSuccess: async () => {
      setEmail("");
      setAgentId("");
      await invalidate();
      pushToast({ title: "Project assignment sent", tone: "success" });
    },
    onError: (error) =>
      pushToast({ title: error.message, tone: "error" }),
  });

  const removePerson = useMutation({
    mutationFn: (userId: string) => projectsApi.removePerson(project.id, userId, companyId),
    onSuccess: async (result) => {
      await invalidate();
      pushToast({
        title: result.remainsViaTeam
          ? "Direct project assignment removed — access remains via the team"
          : "Project assignment removed",
        tone: "success",
      });
    },
    onError: (error) => pushToast({ title: error.message, tone: "error" }),
  });

  const people = peopleQuery.data?.members ?? [];
  const canManage = peopleQuery.data?.canManage === true;

  return (
    <GlassCard className="space-y-5 p-5">
      <div>
        <h2 className="text-lg font-black tracking-tight">People on this project</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          People see this project, its issues, and its agents in their panel. Company-wide data
          stays limited to owners and admins.
        </p>
      </div>

      {people.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border/70 px-4 py-6 text-center text-sm text-muted-foreground">
          No one is assigned to this project yet.
        </p>
      ) : (
        <div className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-background/50">
          {people.map((person) => (
            <div key={person.userId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border/70 bg-secondary/30 text-sm font-black">
                  {person.image ? (
                    <img src={person.image} alt="" className="h-full w-full object-cover" />
                  ) : (
                    person.name.slice(0, 2).toUpperCase()
                  )}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate font-semibold">{person.name}</span>
                    {person.sources.includes("direct") ? <MetaPill>Direct</MetaPill> : null}
                    {person.sources.includes("team") ? (
                      <MetaPill>
                        Team{person.teamRole ? ` · ${person.teamRole}` : ""}
                      </MetaPill>
                    ) : null}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">{person.email}</div>
                  {person.agents.length > 0 ? (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      {person.agents.map((agent) => (
                        <span
                          key={agent.id}
                          className="inline-flex items-center gap-1 rounded-full border border-border/60 bg-secondary/40 px-2 py-0.5 font-semibold"
                        >
                          <AgentAvatar name={agent.name} icon={agent.icon} size="xs" />
                          {agent.name}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
              {canManage && person.sources.includes("direct") ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-muted-foreground hover:text-destructive"
                  onClick={() => removePerson.mutate(person.userId)}
                  disabled={removePerson.isPending}
                  title="Remove direct project assignment"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              ) : null}
            </div>
          ))}
        </div>
      )}

      {canManage ? (
        <div className="rounded-2xl border border-border/70 bg-background/50 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <UserPlus className="h-4 w-4 text-muted-foreground" />
            Assign a person to this project
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="name@company.com"
              aria-label="Person email"
              className="min-w-[220px] flex-1"
              disabled={addPerson.isPending}
            />
            <select
              value={agentId}
              onChange={(event) => setAgentId(event.target.value)}
              aria-label="Agent to operate"
              className="h-10 max-w-[220px] rounded-xl border border-border bg-card px-3 text-sm"
              disabled={addPerson.isPending || teamAgents.length === 0}
            >
              <option value="">
                {teamAgents.length > 0 ? "All project agents" : "No team agents"}
              </option>
              {teamAgents.map((agent: Agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </select>
            <Button
              onClick={() => addPerson.mutate()}
              disabled={addPerson.isPending || !email.trim()}
            >
              {addPerson.isPending ? "Assigning…" : "Assign & send invite"}
            </Button>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Assigning also writes the project membership, agent operating links, and sends the
            Patra invite email.
          </p>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Only company owners/admins and this project&apos;s team lead can change assignments.
        </p>
      )}
    </GlassCard>
  );
}
