import { cn } from "@/lib/utils";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { AgentAvatar, type AgentAvatarSize } from "./AgentAvatar";

type IdentitySize = "xs" | "sm" | "default" | "lg";

export interface IdentityProps {
  name: string;
  avatarUrl?: string | null;
  /** When defined, render the agent badge (photo/icon) instead of initials. */
  agentIcon?: string | null;
  initials?: string;
  size?: IdentitySize;
  className?: string;
}

const agentAvatarSize: Record<IdentitySize, AgentAvatarSize> = {
  xs: "xs",
  sm: "sm",
  default: "md",
  lg: "lg",
};

export function deriveInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

const textSize: Record<IdentitySize, string> = {
  xs: "text-sm",
  sm: "text-xs",
  default: "text-sm",
  lg: "text-sm",
};

export function Identity({
  name,
  avatarUrl,
  agentIcon,
  initials,
  size = "default",
  className,
}: IdentityProps) {
  const displayInitials = initials ?? deriveInitials(name);
  const isAgent = agentIcon !== undefined;

  return (
    <span className={cn("inline-flex gap-1.5 items-center", size === "xs" && "gap-1", size === "lg" && "gap-2", className)}>
      {isAgent ? (
        <AgentAvatar name={name} icon={agentIcon} size={agentAvatarSize[size]} />
      ) : (
        <Avatar size={size}>
          {avatarUrl && <AvatarImage src={avatarUrl} alt={name} />}
          <AvatarFallback>{displayInitials}</AvatarFallback>
        </Avatar>
      )}
      <span className={cn("truncate", textSize[size])}>{name}</span>
    </span>
  );
}
