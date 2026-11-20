import { Router } from "express";
import { requireAdmin } from "../../middleware/auth.middleware";
import * as userController from "./user.controller";

const router = Router();

router.get("/users", requireAdmin, userController.list);
router.post("/users", requireAdmin, userController.create);
router.patch("/users/:id", requireAdmin, userController.update);
router.post("/users/:id/resend-invite", requireAdmin, userController.resendInvite);
router.post("/users/:id/send-password-reset", requireAdmin, userController.sendPasswordReset);

export default router;
