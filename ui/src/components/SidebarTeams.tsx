import { useQuery } from "@tanstack/react-query";
import { teamsApi } from "@/api/teams";
import { useCompany } from "@/context/CompanyContext";
import { queryKeys } from "@/lib/queryKeys";
import { useNavigate } from "@/lib/router";
import { SidebarSection } from "./SidebarSection";
import { SidebarNavItem } from "./SidebarNavItem";
import { Users, Plus } from "lucide-react";

export function SidebarTeams() {
  const { selectedCompanyId } = useCompany();
  const navigate = useNavigate();

  const { data: teams } = useQuery({
    queryKey: queryKeys.teams.list(selectedCompanyId!),
    queryFn: () => teamsApi.list(selectedCompanyId!),
    enabled: !!selectedCompanyId,
  });

  if (!selectedCompanyId) return null;

  return (
    <SidebarSection
      label="Teams"
      headerAction={{
        icon: Plus,
        ariaLabel: "Create a new team",
        // The team name matters now: open the Teams page where the create
        // dialog collects a name instead of silently adding "Default Team".
        onClick: () => navigate("/teams"),
      }}
    >
      {teams && teams.length > 0 ? (
        teams.map((team) => (
          <SidebarNavItem
            key={team.id}
            to={`/teams/${team.id}`}
            label={team.name}
            icon={Users}
          />
        ))
      ) : (
        <div className="text-xs text-muted-foreground px-2 py-1">No teams yet</div>
      )}
    </SidebarSection>
  );
}
