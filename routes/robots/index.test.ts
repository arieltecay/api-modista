import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import {
  startTestServer,
  type TestServer,
} from "../../utils/testing/httpServer.js";

let server: TestServer;
let robotsTxt = "";

before(async () => {
  const { default: robotsRoutes } = await import("./index.js");
  server = await startTestServer((app) => app.use(robotsRoutes));
  const response = await server.get("/robots.txt");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /text\/plain/);
  robotsTxt = String(response.body);
});
after(() => server.close());

/** Google's rule: the longest matching path wins; on a tie, Allow wins. */
const isAllowed = (path: string): boolean => {
  const rules = robotsTxt
    .split("\n")
    .map((line) => line.match(/^(Allow|Disallow):\s*(\S+)/))
    .filter((match): match is RegExpMatchArray => match !== null)
    .filter(([, , prefix]) => path.startsWith(prefix));
  const best = rules.sort(
    (a, b) => b[2].length - a[2].length || (a[1] === "Allow" ? -1 : 1),
  )[0];
  return !best || best[1] === "Allow";
};

test("Googlebot can fetch the public reads the site renders, so course pages are not soft 404s", () => {
  for (const path of [
    "/api/courses",
    "/api/courses/4e8512eb-122d-4c99-93db-1c3bf339552b",
    "/api/landings/slug/camisas",
    "/api/landings/slug/camisas/full",
    "/api/carousel/active",
    "/api/faq/active",
    "/api/testimonials",
    "/api/turnos/course/4e8512eb-122d-4c99-93db-1c3bf339552b",
    "/api/tariffs/search",
  ]) {
    assert.ok(isAllowed(path), `${path} should be allowed`);
  }
});

test("the rest of the API stays blocked for crawlers", () => {
  for (const path of [
    "/api/inscriptions",
    "/api/payment/status/1",
    "/api/chat/whatsapp",
    "/config/x",
  ]) {
    assert.equal(isAllowed(path), false, `${path} should be disallowed`);
  }
});
