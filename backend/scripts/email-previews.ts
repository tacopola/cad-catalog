// Writes every email as an HTML file to look at in a browser. Run: npm run email-previews [dir]
import fs from "node:fs/promises";
import path from "node:path";
import {
  buildAccountEmail,
  inviteEmail,
  resetEmail,
} from "../src/modules/notifications/account-emails";
import { buildEmail, type EmailItem } from "../src/modules/notifications/email-templates";

const out = path.resolve(
  process.argv[2] ?? path.join(import.meta.dirname, "../../sample-files/email-previews")
);
const ctx = {
  project: { id: "p1", code: "P2401", name: "Marina Tower Residences" },
  recipientName: "Sarah Ong",
};
const a101: EmailItem = {
  drawingId: "d1",
  drawingNo: "A-101",
  title: "Ground floor plan",
  revCode: "B",
  changeNote: "Moved gridline C 300 mm east; updated door schedule",
  note: null,
  supersededRevCode: "A",
  uploaderName: "Ken Lim",
  actorName: "Maria Tan",
};
const s301: EmailItem = {
  ...a101,
  drawingId: "d2",
  drawingNo: "S-301",
  title: "Level 3 beam layout",
  revCode: "C",
  supersededRevCode: "B",
  changeNote: "Beam B12 resized",
};

const emails = {
  "1-for-review": buildEmail("review_requested", ctx, [a101]),
  "2-for-review-several": buildEmail("review_requested", ctx, [a101, s301]),
  "3-returned": buildEmail("returned", ctx, [
    { ...a101, note: "Gridline C clashes with the column at C/4. Please check against S-201." },
  ]),
  "4-issued": buildEmail("issued", ctx, [a101, s301]),
  "5-withdrawn": buildEmail("voided", ctx, [{ ...a101, note: "Uploaded to the wrong project" }]),
  "6-stamp-failed": buildEmail("stamp_failed", ctx, [a101]),
  "7-invite": buildAccountEmail(
    inviteEmail("Ken Lim", "https://drawings.example.com/accept-invite?token=example")
  ),
  "8-password-reset": buildAccountEmail(
    resetEmail("https://drawings.example.com/reset-password?token=example")
  ),
};

await fs.mkdir(out, { recursive: true });
for (const [name, e] of Object.entries(emails)) {
  await fs.writeFile(
    path.join(out, `${name}.html`),
    e.html.replace("<title>", `<title>${e.subject} | `)
  );
  console.log(`${name}.html  ·  ${e.subject}`);
}
console.log(`Written to ${out}`);
