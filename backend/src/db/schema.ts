import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// ---------- Enums ----------

export const projectStatus = pgEnum("project_status", ["active", "completed", "archived"]);
export const memberRole = pgEnum("member_role", ["viewer", "uploader", "approver", "controller"]);
export const partyType = pgEnum("party_type", ["consultant", "subcontractor", "client"]);
export const drawingOrigin = pgEnum("drawing_origin", ["consultant", "in_house"]);
export const revisionStatus = pgEnum("revision_status", [
  "draft",
  "in_review",
  "issued",
  "superseded",
  "void",
]);
export const stampStatus = pgEnum("stamp_status", ["pending", "done", "failed"]);
export const stampPosition = pgEnum("stamp_position", [
  "top_right",
  "top_left",
  "bottom_right",
  "bottom_left",
]);
export const fileKind = pgEnum("file_kind", ["dwg", "pdf", "pdf_stamped", "xref_zip"]);
export const fileStatus = pgEnum("file_status", ["pending", "uploaded", "rejected"]);
export const transmittalPurpose = pgEnum("transmittal_purpose", [
  "for_construction",
  "for_approval",
  "for_coordination",
  "for_information",
]);
export const responseCode = pgEnum("response_code", ["A", "B", "C"]);
export const notificationKind = pgEnum("notification_kind", [
  "review_requested",
  "returned",
  "issued",
  "voided",
  "stamp_failed",
]);
export const notificationStatus = pgEnum("notification_status", ["pending", "sent", "failed"]);

const createdAt = timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

// ---------- People, sessions, projects ----------

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  // Stored lowercased.
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  // Null until an invited user chooses a password
  passwordHash: text("password_hash"),
  // Admin-created accounts start with a temporary password.
  mustChangePassword: boolean("must_change_password").notNull().default(true),
  isActive: boolean("is_active").notNull().default(true),
  isAdmin: boolean("is_admin").notNull().default(false),
  // Reserved for Entra ID SSO in a later phase.
  entraOid: text("entra_oid").unique(),
  createdAt,
});

// Signed-in browsers. The cookie holds a random token; only its SHA-256 is stored.
// Deleting a user's rows signs them out everywhere
export const sessions = pgTable(
  "sessions",
  {
    idHash: text("id_hash").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt,
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("sessions_user_idx").on(t.userId), index("sessions_expires_idx").on(t.expiresAt)]
);

export const authTokenPurpose = pgEnum("auth_token_purpose", ["invite", "password_reset"]);

// Single-use emailed links: invites and password resets. Only the token's SHA-256 is stored
export const authTokens = pgTable(
  "auth_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    purpose: authTokenPurpose("purpose").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt,
  },
  (t) => [index("auth_tokens_user_idx").on(t.userId)]
);

export const projects = pgTable("projects", {
  id: uuid("id").primaryKey().defaultRandom(),
  // Stored uppercased, e.g. P2401. Used as the prefix of in-house drawing numbers.
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  status: projectStatus("status").notNull().default("active"),
  // Whether an uploader may approve their own in-house revision on this project.
  allowSelfApproval: boolean("allow_self_approval").notNull().default(false),
  stampPosition: stampPosition("stamp_position").notNull().default("top_right"),
  // Optional project picture in the bucket (server-generated key). A new key per upload
  imageKey: text("image_key"),
  createdAt,
});

export const projectMembers = pgTable(
  "project_members",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: memberRole("role").notNull().default("viewer"),
    // Per-project email mute switch.
    notify: boolean("notify").notNull().default(true),
    createdAt,
  },
  (t) => [primaryKey({ columns: [t.projectId, t.userId] })]
);

// Consultants, subcontractors and clients: anyone drawings come from or go to.
export const parties = pgTable("parties", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  type: partyType("type").notNull(),
  email: text("email"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt,
});

// ---------- Lookups and numbering ----------

export const disciplines = pgTable("disciplines", {
  code: text("code").primaryKey(),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
});

export const drawingTypes = pgTable("drawing_types", {
  code: text("code").primaryKey(),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
});

// One counter per project + discipline + type. Incremented with an upsert inside the
// transaction that creates an in-house drawing.
export const drawingCounters = pgTable(
  "drawing_counters",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    disciplineCode: text("discipline_code")
      .notNull()
      .references(() => disciplines.code),
    typeCode: text("type_code")
      .notNull()
      .references(() => drawingTypes.code),
    lastSeq: integer("last_seq").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.disciplineCode, t.typeCode] })]
);

// ---------- Drawings, revisions, files ----------

export const drawings = pgTable(
  "drawings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id),
    // Authoring party. Required for consultant drawings, null for in-house.
    partyId: uuid("party_id").references(() => parties.id),
    // Trimmed and uppercased before storing.
    drawingNo: text("drawing_no").notNull(),
    title: text("title").notNull(),
    origin: drawingOrigin("origin").notNull(),
    disciplineCode: text("discipline_code")
      .notNull()
      .references(() => disciplines.code),
    // Both required for in-house drawings, null for consultant drawings.
    typeCode: text("type_code").references(() => drawingTypes.code),
    level: text("level"),
    // Points at the single issued revision. Updated in the same transaction as the issue.
    currentRevisionId: uuid("current_revision_id").references((): AnyPgColumn => revisions.id, {
      onDelete: "set null",
    }),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt,
  },
  (t) => [
    unique("drawings_project_no_uq").on(t.projectId, t.drawingNo),
    index("drawings_project_discipline_idx").on(t.projectId, t.disciplineCode),
  ]
);

// A revision is editable only while it is a draft. Once issued it is never edited or deleted.
// Only a revision that has never been submitted may be discarded.
export const revisions = pgTable(
  "revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    drawingId: uuid("drawing_id")
      .notNull()
      .references(() => drawings.id, { onDelete: "cascade" }),
    // Trimmed and uppercased before storing.
    revCode: text("rev_code").notNull(),
    status: revisionStatus("status").notNull().default("draft"),
    changeNote: text("change_note").notNull(),
    uploadedBy: uuid("uploaded_by")
      .notNull()
      .references(() => users.id),
    reviewedBy: uuid("reviewed_by").references(() => users.id),
    issuedAt: timestamp("issued_at", { withTimezone: true }),
    voidReason: text("void_reason"),
    // Random, URL-safe, 128+ bits. The only identifier exposed on the public QR page.
    qrToken: text("qr_token").notNull().unique(),
    // Null until the revision is issued. Back to pending while the stamp is regenerated
    // after supersede or void, so viewers never get a stale "issued" copy.
    stampStatus: stampStatus("stamp_status"),
    createdAt,
  },
  (t) => [
    unique("revisions_drawing_rev_uq").on(t.drawingId, t.revCode),
    // Database-level guard: a drawing can have only one issued revision at a time.
    uniqueIndex("revisions_one_issued_uq")
      .on(t.drawingId)
      .where(sql`${t.status} = 'issued'`),
    index("revisions_status_idx").on(t.status),
  ]
);

export const files = pgTable(
  "files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    revisionId: uuid("revision_id")
      .notNull()
      .references(() => revisions.id, { onDelete: "cascade" }),
    kind: fileKind("kind").notNull(),
    status: fileStatus("status").notNull().default("pending"),
    rejectReason: text("reject_reason"),
    // Server-generated key. Never contains the user's filename.
    s3Key: text("s3_key").notNull().unique(),
    // Official filename, applied at download time via Content-Disposition.
    displayName: text("display_name").notNull(),
    originalName: text("original_name").notNull(),
    // Hex-encoded. Null only for generated files (pdf_stamped).
    sha256: text("sha256"),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    createdAt,
  },
  (t) => [index("files_revision_idx").on(t.revisionId), index("files_sha256_idx").on(t.sha256)]
);

// ---------- Transmittals (outgoing). Tables only in the MVP, no screens. ----------

export const transmittals = pgTable(
  "transmittals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id),
    transmittalNo: text("transmittal_no").notNull(),
    partyId: uuid("party_id")
      .notNull()
      .references(() => parties.id),
    purpose: transmittalPurpose("purpose").notNull(),
    note: text("note"),
    sentBy: uuid("sent_by")
      .notNull()
      .references(() => users.id),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("transmittals_project_no_uq").on(t.projectId, t.transmittalNo)]
);

export const transmittalItems = pgTable(
  "transmittal_items",
  {
    transmittalId: uuid("transmittal_id")
      .notNull()
      .references(() => transmittals.id, { onDelete: "cascade" }),
    revisionId: uuid("revision_id")
      .notNull()
      .references(() => revisions.id),
  },
  (t) => [primaryKey({ columns: [t.transmittalId, t.revisionId] })]
);

// ---------- Shop drawing submissions. Tables only in the MVP, no screens. ----------

export const submissions = pgTable(
  "submissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id),
    submissionNo: text("submission_no").notNull(),
    partyId: uuid("party_id")
      .notNull()
      .references(() => parties.id),
    submittedBy: uuid("submitted_by")
      .notNull()
      .references(() => users.id),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
    dueAt: timestamp("due_at", { withTimezone: true }),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
  },
  (t) => [
    unique("submissions_project_no_uq").on(t.projectId, t.submissionNo),
    index("submissions_open_idx")
      .on(t.projectId, t.dueAt)
      .where(sql`${t.respondedAt} is null`),
  ]
);

export const submissionItems = pgTable(
  "submission_items",
  {
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => submissions.id, { onDelete: "cascade" }),
    revisionId: uuid("revision_id")
      .notNull()
      .references(() => revisions.id),
    // Null until the consultant responds.
    responseCode: responseCode("response_code"),
    comments: text("comments"),
  },
  (t) => [primaryKey({ columns: [t.submissionId, t.revisionId] })]
);

// ---------- Event log and notification outbox ----------

// Append-only.
export const events = pgTable(
  "events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id),
    // Set null when a never-submitted draft is discarded; meta keeps drawingNo and revCode.
    revisionId: uuid("revision_id").references(() => revisions.id, { onDelete: "set null" }),
    // Kept so drawing-level events (drawing.updated) and the activity log survive a discard
    drawingId: uuid("drawing_id").references(() => drawings.id, { onDelete: "set null" }),
    // Null for system actions and for public QR checks.
    userId: uuid("user_id").references(() => users.id),
    type: text("type").notNull(),
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
    createdAt,
  },
  (t) => [
    index("events_project_time_idx").on(t.projectId, t.createdAt),
    index("events_revision_idx").on(t.revisionId),
    index("events_drawing_idx").on(t.drawingId),
    index("events_type_idx").on(t.type),
  ]
);

// One row per recipient per event. A scheduled job groups pending rows into emails.
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    kind: notificationKind("kind").notNull(),
    status: notificationStatus("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt,
  },
  (t) => [
    unique("notifications_user_event_uq").on(t.userId, t.eventId),
    index("notifications_pending_idx").on(t.status, t.createdAt),
  ]
);

export type Role = (typeof memberRole.enumValues)[number];
export type RevisionStatus = (typeof revisionStatus.enumValues)[number];
export type FileKind = (typeof fileKind.enumValues)[number];
