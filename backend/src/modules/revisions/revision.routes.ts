import { Router } from "express";
import { requireProjectRole } from "../../middleware/project-access.middleware";
import * as revisionController from "./revision.controller";

const router = Router();

router.post(
  "/projects/:id/uploads",
  requireProjectRole("uploader"),
  revisionController.startUploads
);
router.get("/reviews", revisionController.reviews);
// Before /revisions/:id, so "transition-batch" isn't read as an id. Access is checked per revision
router.post("/revisions/transition-batch", revisionController.transitionBatch);

// Draft edits: the service also checks "uploader of this draft, or controller"
router.patch(
  "/revisions/:id",
  requireProjectRole("uploader", "revision"),
  revisionController.updateDraft
);
router.post(
  "/revisions/:id/files",
  requireProjectRole("uploader", "revision"),
  revisionController.addFile
);
router.delete(
  "/revisions/:id/files/:fileId",
  requireProjectRole("uploader", "revision"),
  revisionController.removeFile
);
router.delete(
  "/revisions/:id",
  requireProjectRole("uploader", "revision"),
  revisionController.discard
);

// Workflow rules (section 9) are checked by transitionRevision
router.post(
  "/revisions/:id/transition",
  requireProjectRole("uploader", "revision"),
  revisionController.transition
);
router.post(
  "/revisions/:id/restamp",
  requireProjectRole("controller", "revision"),
  revisionController.restamp
);

export default router;
