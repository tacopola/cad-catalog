import { Router } from "express";
import { authenticate } from "../../middleware/auth.middleware";
import { rateLimit } from "../../middleware/rate-limit";
import * as authController from "./auth.controller";

const router = Router();

// 5 attempts a minute per email. Per IP the limit is higher, because a site office's
// staff share one public address
const perEmail = rateLimit({
  max: 5,
  windowMs: 60_000,
  key: (req) => {
    const email = String(req.body?.email ?? "")
      .trim()
      .toLowerCase();
    return email ? [`email:${email}`] : [];
  },
});
const perIp = rateLimit({ max: 30, windowMs: 60_000, key: (req) => [`ip:${req.ip}`] });
const loginLimit = [perIp, perEmail];

router.post("/login", loginLimit, authController.login);
router.post("/logout", authController.logout);
router.get("/me", authenticate, authController.me);
// Emailed links (no session)
router.post("/invite/accept", perIp, authController.acceptInvite);
router.post("/password/reset", perIp, authController.resetPassword);
router.post("/change-password", loginLimit, authenticate, authController.changePassword);

export default router;
