import { Router } from "express";
import { requireProjectRole } from "../../middleware/project-access.middleware";
import * as fileController from "./file.controller";

const router = Router();

router.post("/files/:id/complete", requireProjectRole("uploader", "file"), fileController.complete);
router.get("/files/:id/download", requireProjectRole("viewer", "file"), fileController.download);

export default router;
