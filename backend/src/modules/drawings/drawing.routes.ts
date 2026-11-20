import { Router } from "express";
import { requireProjectRole } from "../../middleware/project-access.middleware";
import * as drawingController from "./drawing.controller";

const router = Router();

router.get("/projects/:id/drawings", requireProjectRole("viewer"), drawingController.register);
router.get("/projects/:id/next-rev", requireProjectRole("uploader"), drawingController.nextRev);
router.get("/drawings/:id", requireProjectRole("viewer", "drawing"), drawingController.get);
router.patch(
  "/drawings/:id",
  requireProjectRole("controller", "drawing"),
  drawingController.update
);
router.get(
  "/drawings/:id/events",
  requireProjectRole("viewer", "drawing"),
  drawingController.events
);

export default router;
