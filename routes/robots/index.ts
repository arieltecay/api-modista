import { Router } from "express";

/**
 * Public reads the site renders. Google needs them to render the SPA: blocked,
 * course pages showed "Network Error" and were reported as soft 404s.
 * Admin routes under these prefixes still require a session.
 */
const PUBLIC_READ_PATHS = [
  "/api/courses",
  "/api/landings/slug/",
  "/api/carousel/active",
  "/api/faq/active",
  "/api/testimonials",
  "/api/turnos/course/",
  "/api/tariffs",
];

const ROBOTS_TXT = [
  "User-agent: *",
  ...PUBLIC_READ_PATHS.map((path) => `Allow: ${path}`),
  "Disallow: /api/",
  "Disallow: /config/",
  "Allow: /",
].join("\n");

const router = Router();

router.get("/robots.txt", (_req, res) => {
  res.type("text/plain").send(ROBOTS_TXT);
});

export default router;
