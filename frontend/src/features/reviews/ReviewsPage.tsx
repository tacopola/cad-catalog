import { useState } from "react";
import { Link } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Textarea } from "@/components/shared/Field";
import { Modal } from "@/components/shared/Modal";
import { PageHeader } from "@/components/shared/PageHeader";
import { EmptyState, LoadError, TableSkeleton } from "@/components/shared/PageSkeletons";
import { useSessionUser } from "@/features/auth/api";
import { drawingKeys, transition, useReviews, type ReviewItem } from "@/features/drawings/api";
import { errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";

export function ReviewsPage() {
  const user = useSessionUser();
  const queryClient = useQueryClient();
  const reviews = useReviews();
  const [returning, setReturning] = useState<ReviewItem | null>(null);
  const [note, setNote] = useState("");

  async function act(r: ReviewItem, action: "issue" | "return", comment?: string) {
    try {
      await transition(r.revisionId, action, comment);
      toast.success(
        action === "issue"
          ? `${r.drawingNo} ${r.revCode} issued`
          : `${r.drawingNo} ${r.revCode} returned`
      );
      setReturning(null);
      setNote("");
      await queryClient.invalidateQueries({ queryKey: drawingKeys.reviews });
      await queryClient.invalidateQueries({ queryKey: ["register", r.projectId] });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const selfBlocked = (r: ReviewItem) =>
    r.origin === "in_house" && r.uploadedBy === user.id && !r.allowSelfApproval;

  return (
    <>
      <PageHeader
        title="My reviews"
        description="Revisions waiting for an approver or document controller."
      />
      <main className="flex-1 px-4 py-6 sm:px-8">
        {reviews.isError ? (
          <LoadError error={reviews.error} onRetry={() => reviews.refetch()} />
        ) : !reviews.data ? (
          <TableSkeleton rows={4} cols={5} />
        ) : !reviews.data.length ? (
          <EmptyState title="Nothing to review">
            When someone sends a revision for review, it appears here and you get an email.
          </EmptyState>
        ) : (
          <Card className="divide-y divide-border">
            {reviews.data.map((r) => (
              <div
                key={r.revisionId}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <Link
                    to={`/drawings/${r.drawingId}`}
                    className="break-all font-mono font-semibold hover:underline"
                  >
                    {r.drawingNo} · {r.revCode}
                  </Link>
                  <p className="text-sm">{r.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {r.projectCode} · from {r.uploaderName} · {formatDateTime(r.submittedAt)} ·{" "}
                    {r.changeNote}
                  </p>
                </div>
                <div className="flex gap-2">
                  {selfBlocked(r) ? (
                    <span className="text-xs text-muted-foreground">
                      Your upload: someone else issues it
                    </span>
                  ) : (
                    <Button size="sm" onClick={() => act(r, "issue")}>
                      Issue
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={() => setReturning(r)}>
                    Return
                  </Button>
                </div>
              </div>
            ))}
          </Card>
        )}
      </main>
      <Modal
        open={Boolean(returning)}
        onClose={() => setReturning(null)}
        title={`Return ${returning?.drawingNo} ${returning?.revCode}`}
      >
        <div className="space-y-4">
          <Field label="Comment for the uploader">
            <Textarea autoFocus value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setReturning(null)}>
              Cancel
            </Button>
            <Button
              disabled={!note.trim()}
              onClick={() => returning && act(returning, "return", note)}
            >
              Return
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
