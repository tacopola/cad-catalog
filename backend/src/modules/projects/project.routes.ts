import { Router } from "express";
import { requireAdmin } from "../../middleware/auth.middleware";
import { requireProjectRole } from "../../middleware/project-access.middleware";
import * as projectController from "./project.controller";

const router = Router();

router.get("/projects", projectController.list);
router.post("/projects", requireAdmin, projectController.create);
router.get("/projects/:id", requireProjectRole("viewer"), projectController.get);
// The service decides per field (admin: name, status; controller: settings)
router.patch(
  "/projects/:id",
  requireProjectRole("controller", "project", { allowClosed: true }),
  projectController.update
);
// The project picture: anyone on the project sees it, admins change it
router.get("/projects/:id/image", requireProjectRole("viewer"), projectController.image);
router.post(
  "/projects/:id/image",
  requireAdmin,
  requireProjectRole("controller"),
  projectController.startImage
);
router.post(
  "/projects/:id/image/complete",
  requireAdmin,
  requireProjectRole("controller"),
  projectController.completeImage
);
router.delete(
  "/projects/:id/image",
  requireAdmin,
  requireProjectRole("controller"),
  projectController.removeImage
);
router.get("/projects/:id/members", requireProjectRole("viewer"), projectController.listMembers);
// People a controller can add (name and email only)
router.get(
  "/projects/:id/user-search",
  requireProjectRole("controller"),
  projectController.searchUsers
);
// Any member may change their own mute switch; the service checks the rest
router.put(
  "/projects/:id/members/:userId",
  requireProjectRole("viewer"),
  projectController.putMember
);
router.delete(
  "/projects/:id/members/:userId",
  requireProjectRole("controller"),
  projectController.removeMember
);

export default router;
