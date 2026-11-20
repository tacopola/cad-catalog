import { useQuery } from "@tanstack/react-query";
import { api, qs } from "@/lib/api";
import type { FileKind, Origin, RevisionStatus, Role } from "@/lib/domain";

export interface RegisterRow {
  drawingId: string;
  drawingNo: string;
  title: string;
  disciplineCode: string;
  origin: Origin;
  revisionId: string;
  revCode: string;
  status: RevisionStatus;
  issuedAt: string | null;
  stampStatus: "pending" | "done" | "failed" | null;
  currentRevCode: string | null;
}

export interface RegisterQuery {
  q?: string;
  discipline?: string;
  status?: string;
  origin?: string;
  view?: "current" | "all";
  sort?: string;
  page?: number;
  pageSize?: number;
}

export interface DrawingFile {
  id: string;
  kind: FileKind;
  status: "pending" | "uploaded" | "rejected";
  displayName: string;
  sizeBytes: number;
  originalName?: string;
  rejectReason?: string | null;
}

export interface Revision {
  id: string;
  revCode: string;
  status: RevisionStatus;
  changeNote: string;
  uploadedBy: string;
  uploaderName: string;
  reviewerName: string | null;
  issuedAt: string | null;
  voidReason: string | null;
  stampStatus: "pending" | "done" | "failed" | null;
  createdAt: string;
  files: DrawingFile[];
}

export interface Drawing {
  id: string;
  projectId: string;
  drawingNo: string;
  title: string;
  origin: Origin;
  disciplineCode: string;
  disciplineName: string;
  typeCode: string | null;
  typeName: string | null;
  level: string | null;
  partyName: string | null;
  currentRevisionId: string | null;
  project: {
    id: string;
    code: string;
    name: string;
    status: string;
    allowSelfApproval: boolean;
    role: Role;
  };
  revisions: Revision[];
}

export interface ActivityEvent {
  id: string;
  type: string;
  createdAt: string;
  userName: string | null;
  text: string;
}

export const drawingKeys = {
  register: (projectId: string, q: RegisterQuery) => ["register", projectId, q] as const,
  drawing: (id: string) => ["drawings", id] as const,
  events: (id: string) => ["drawings", id, "events"] as const,
  reviews: ["reviews"] as const,
};

export const useRegister = (projectId: string, q: RegisterQuery) =>
  useQuery({
    queryKey: drawingKeys.register(projectId, q),
    queryFn: () =>
      api<{ items: RegisterRow[]; total: number }>(
        `/projects/${projectId}/drawings${qs({ ...q })}`
      ),
    placeholderData: (prev) => prev,
  });

export const useDrawing = (id: string) =>
  useQuery({
    queryKey: drawingKeys.drawing(id),
    queryFn: () => api<Drawing>(`/drawings/${id}`),
    enabled: Boolean(id),
    // While a stamp is being made, check back
    refetchInterval: (q) =>
      q.state.data?.revisions.some((r) => r.stampStatus === "pending") ? 5000 : false,
  });

export const useDrawingEvents = (id: string) =>
  useQuery({
    queryKey: drawingKeys.events(id),
    queryFn: () => api<ActivityEvent[]>(`/drawings/${id}/events?limit=100`),
  });

export interface ReviewItem {
  revisionId: string;
  revCode: string;
  changeNote: string;
  uploadedBy: string;
  uploaderName: string;
  submittedAt: string;
  drawingId: string;
  drawingNo: string;
  title: string;
  origin: Origin;
  projectId: string;
  projectCode: string;
  projectName: string;
  allowSelfApproval: boolean;
}

export const useReviews = (enabled = true) =>
  useQuery({
    queryKey: drawingKeys.reviews,
    queryFn: () => api<ReviewItem[]>("/reviews"),
    refetchInterval: 60_000,
    enabled,
  });

export type Action = "submit" | "return" | "issue" | "void";

export const transition = (revisionId: string, action: Action, note?: string) =>
  api<{ status: RevisionStatus }>(`/revisions/${revisionId}/transition`, {
    method: "POST",
    body: { action, note },
  });

export interface BatchResult {
  revisionId: string;
  ok: boolean;
  status?: RevisionStatus;
  drawingNo?: string;
  revCode?: string;
  error?: { code: string; message: string };
}

export const transitionBatch = (revisionIds: string[], action: Action, note?: string) =>
  api<{ results: BatchResult[] }>("/revisions/transition-batch", {
    method: "POST",
    body: { revisionIds, action, note },
  });

export const downloadUrl = (fileId: string, inline = false) =>
  `/api/files/${fileId}/download${inline ? "?inline=1" : ""}`;
