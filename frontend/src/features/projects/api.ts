import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { putFile, sha256 } from "@/lib/upload";
import type { Role } from "@/lib/domain";

export type ProjectStatus = "active" | "completed" | "archived";
export type StampPosition = "top_right" | "top_left" | "bottom_right" | "bottom_left";

export interface ProjectSummary {
  id: string;
  code: string;
  name: string;
  status: ProjectStatus;
  role: Role | null;
  drawingCount: number;
  // /api/projects/:id/image?v=..., or null without a picture
  imageUrl: string | null;
}

export interface Project extends Omit<ProjectSummary, "drawingCount" | "role"> {
  role: Role;
  allowSelfApproval: boolean;
  stampPosition: StampPosition;
  isMember: boolean;
  notify: boolean;
}

export interface Member {
  userId: string;
  name: string;
  email: string;
  isActive: boolean;
  role: Role;
  notify: boolean;
}

export interface Party {
  id: string;
  name: string;
  type: "consultant" | "subcontractor" | "client";
  email: string | null;
  isActive: boolean;
}

export interface Lookups {
  disciplines: { code: string; name: string }[];
  drawingTypes: { code: string; name: string }[];
}

export const keys = {
  projects: ["projects"] as const,
  project: (id: string) => ["projects", id] as const,
  members: (id: string) => ["projects", id, "members"] as const,
  parties: ["parties"] as const,
  lookups: ["lookups"] as const,
};

export const useProjects = () =>
  useQuery({ queryKey: keys.projects, queryFn: () => api<ProjectSummary[]>("/projects") });
export const useProject = (id: string) =>
  useQuery({ queryKey: keys.project(id), queryFn: () => api<Project>(`/projects/${id}`) });
export const useMembers = (id: string) =>
  useQuery({ queryKey: keys.members(id), queryFn: () => api<Member[]>(`/projects/${id}/members`) });
export const useParties = () =>
  useQuery({ queryKey: keys.parties, queryFn: () => api<Party[]>("/parties") });
export const useLookups = () =>
  useQuery({
    queryKey: keys.lookups,
    queryFn: () => api<Lookups>("/lookups"),
    staleTime: Infinity,
  });

export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export function imageProblem(file: File): string | null {
  if (!IMAGE_TYPES.includes(file.type)) return "Choose a JPEG, PNG or WebP picture.";
  if (file.size > MAX_IMAGE_BYTES) return "The picture must be 5 MB or smaller.";
  return null;
}

// Straight to storage, like drawings: presign, PUT, then the API checks it
export async function uploadProjectImage(projectId: string, file: File) {
  const start = await api<{ key: string; uploadUrl: string; headers: Record<string, string> }>(
    `/projects/${projectId}/image`,
    {
      method: "POST",
      body: { contentType: file.type, sizeBytes: file.size, sha256: await sha256(file) },
    }
  );
  await putFile(start.uploadUrl, start.headers, file, () => {});
  await api(`/projects/${projectId}/image/complete`, { method: "POST", body: { key: start.key } });
}

export const STAMP_POSITIONS: Record<StampPosition, string> = {
  top_right: "Top right",
  top_left: "Top left",
  bottom_right: "Bottom right",
  bottom_left: "Bottom left",
};
