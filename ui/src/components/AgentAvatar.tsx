import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { AgentIcon, isAgentImageIcon } from "./AgentIconPicker";

export type AgentAvatarSize = "xs" | "sm" | "md" | "lg" | "xl";

const AVATAR_SIZES: Record<AgentAvatarSize, string> = {
  xs: "h-5 w-5",
  sm: "h-7 w-7",
  md: "h-9 w-9",
  lg: "h-11 w-11",
  xl: "h-14 w-14",
};

const ICON_SIZES: Record<AgentAvatarSize, string> = {
  xs: "h-3 w-3",
  sm: "h-4 w-4",
  md: "h-5 w-5",
  lg: "h-6 w-6",
  xl: "h-7 w-7",
};



/**
 * Consistent agent profile badge: uploaded image when present, otherwise the
 * named icon or initials, with a ring/shadow and optional presence dot.
 */
export function AgentAvatar({
  name,
  icon,
  size = "md",
  presence = false,
  className,
}: {
  name: string;
  icon: string | null | undefined;
  size?: AgentAvatarSize;
  presence?: boolean;
  className?: string;
}) {
  const isImage = isAgentImageIcon(icon);
  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      <Avatar
        aria-label={name}
        className={cn(
          "border border-border/70 bg-card shadow-sm ring-2 ring-background",
          AVATAR_SIZES[size],
        )}
      >
        <AvatarFallback className="bg-secondary/20 font-bold text-foreground">
          <AgentIcon
            icon={icon ?? "bot"}
            className={isImage ? "h-full w-full" : ICON_SIZES[size]}
          />
        </AvatarFallback>
      </Avatar>
      {presence ? (
        <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-background bg-emerald-500" />
      ) : null}
    </span>
  );
}
