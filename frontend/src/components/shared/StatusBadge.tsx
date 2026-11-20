import { cn } from "@/lib/utils";
import { STATUS_LABELS, type RevisionStatus } from "@/lib/domain";

// The same colours everywhere
const STYLES: Record<RevisionStatus, string> = {
  draft: "border-transparent bg-secondary text-secondary-foreground",
  in_review: "border-transparent bg-warning text-warning-foreground",
  issued: "border-transparent bg-success text-success-foreground",
  superseded: "border-destructive text-destructive bg-transparent",
  void: "border-transparent bg-muted text-muted-foreground line-through",
};

export function StatusBadge({ status, className }: { status: RevisionStatus; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold",
        STYLES[status],
        className
      )}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}
