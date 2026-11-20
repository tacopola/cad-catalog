import crypto from "node:crypto";
import { badRequest, conflict, notFound } from "../../lib/errors";
import { head, presignImage, presignPut, readBytes } from "../../lib/s3";
import * as eventService from "../events/event.service";
import * as projectRepository from "./project.repository";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

// No SVG: it can carry scripts
const TYPES = {
  jpg: {
    contentType: "image/jpeg",
    magic: (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  png: {
    contentType: "image/png",
    magic: (b: Buffer) =>
      b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  webp: {
    contentType: "image/webp",
    magic: (b: Buffer) =>
      b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP",
  },
} as const;
type Ext = keyof typeof TYPES;

const extOf = (contentType: string) =>
  (Object.keys(TYPES) as Ext[]).find((e) => TYPES[e].contentType === contentType);

const keyPattern = (projectId: string) =>
  new RegExp(`^projects/${projectId}/image/[0-9a-f-]{36}\\.(jpg|png|webp)$`);

// Step 1: a presigned PUT to a new server-generated key
export async function start(
  projectId: string,
  input: { contentType: string; sizeBytes: number; sha256: string }
) {
  const ext = extOf(input.contentType);
  if (!ext) throw badRequest("The picture must be a JPEG, PNG or WebP image.", "invalid_image");
  if (input.sizeBytes > MAX_IMAGE_BYTES)
    throw badRequest("The picture must be 5 MB or smaller.", "invalid_image");
  const key = `projects/${projectId}/image/${crypto.randomUUID()}.${ext}`;
  const { url, headers } = await presignPut(key, input.sizeBytes, input.sha256);
  return { key, uploadUrl: url, headers };
}

// Step 2: the browser uploaded it. Check it really is an image, then use it
export async function complete(projectId: string, actorId: string, key: string) {
  if (!keyPattern(projectId).test(key)) throw badRequest("Unknown upload.", "invalid_image");
  const stored = await head(key);
  if (!stored)
    throw conflict("not_uploaded", "The picture has not reached storage yet. Upload it again.");
  if (stored.sizeBytes > MAX_IMAGE_BYTES)
    throw badRequest("The picture must be 5 MB or smaller.", "invalid_image");
  const ext = key.split(".").pop() as Ext;
  if (!TYPES[ext].magic(Buffer.from(await readBytes(key, "bytes=0-15"))))
    throw badRequest("This file is not a valid image.", "invalid_image");
  await setKey(projectId, actorId, key);
}

export async function remove(projectId: string, actorId: string) {
  await setKey(projectId, actorId, null);
}

async function setKey(projectId: string, actorId: string, imageKey: string | null) {
  await projectRepository.update(projectId, { imageKey });
  await eventService.record({
    projectId,
    userId: actorId,
    type: "project.updated",
    meta: { changes: { image: imageKey ? "changed" : "removed" } },
  });
}

// A link to the picture, for <img src>
export async function url(projectId: string) {
  const project = await projectRepository.findById(projectId);
  if (!project?.imageKey) throw notFound("This project has no picture.");
  const ext = project.imageKey.split(".").pop() as Ext;
  return presignImage(project.imageKey, TYPES[ext].contentType);
}
