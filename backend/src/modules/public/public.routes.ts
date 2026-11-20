import { Router } from "express";
import { z } from "zod";
import { notFound } from "../../lib/errors";
import { SESSION_COOKIE } from "../../lib/session";
import { rateLimit } from "../../middleware/rate-limit";
import * as authService from "../auth/auth.service";
import * as publicService from "./public.service";

const router = Router();

const tokenParams = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/) });

// No sign-in needed: anyone holding a print can check it. 30 a minute per IP
router.get(
  "/public/check/:token",
  rateLimit({ max: 30, windowMs: 60_000, key: (req) => [`check:${req.ip}`] }),
  async (req, res) => {
    const parsed = tokenParams.safeParse(req.params);
    if (!parsed.success) throw notFound("This code is not recognised.");
    // A signed-in member also gets a link to the drawing
    const viewer = await authService.sessionUser(req.cookies?.[SESSION_COOKIE]);
    res.set("Cache-Control", "no-store");
    res.json(await publicService.check(parsed.data.token, viewer));
  }
);

export default router;
