import { useQuery } from "@tanstack/react-query";
import { accessApi } from "@/api/access";
import { queryKeys } from "@/lib/queryKeys";

/**
 * Capability hook for the current human in the current company.
 *
 * The UI is one app with two layers: a company workspace and an instance
 * administration console. This hook is the single place that decides which
 * navigation/actions a human may see; server routes remain the authority.
 */
export function useCompanyAccess(companyId: string | null) {
  const boardAccess = useQuery({
    queryKey: queryKeys.access.currentBoardAccess,
    queryFn: () => accessApi.getCurrentBoardAccess(),
    retry: false,
  });

  const companyAccess = useQuery({
    queryKey: queryKeys.access.companyAccessMe(companyId ?? "__none__"),
    queryFn: () => accessApi.getMyCompanyAccess(companyId!),
    enabled: !!companyId,
    retry: false,
  });

  const boardKnown = boardAccess.isSuccess;
  const companyKnown = companyAccess.isSuccess;

  return {
    boardAccess: boardAccess.data,
    companyAccess: companyAccess.data,
    // While access is loading, avoid hiding the whole console on the first
    // paint. Once the server answers, unknown capabilities fail closed.
    isInstanceAdmin: boardKnown ? boardAccess.data?.isInstanceAdmin === true : true,
    canManageMembers: companyKnown ? companyAccess.data?.canManageMembers === true : true,
    canInviteUsers: companyKnown ? companyAccess.data?.canInviteUsers === true : true,
    canApproveJoinRequests: companyKnown
      ? companyAccess.data?.canApproveJoinRequests === true
      : true,
    isLoading: boardAccess.isLoading || companyAccess.isLoading,
  };
}
