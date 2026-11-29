import assert from "node:assert/strict";
import { test } from "node:test";
import { Hono } from "hono";
import { access } from "../server/access.ts";

function make(password: string | undefined) {
  const app = new Hono();
  app.use("*", access(password));
  app.all("*", (c) => c.text("inside"));
  return app;
}
const login = (app: Hono, password: string) => app.request("/login", { method: "POST", body: new URLSearchParams({ password }) });

test("without a password everything is open", async () => {
  const app = make(undefined);
  for (const path of ["/", "/api/listen", "/api/turn"]) assert.equal((await app.request(path)).status, 200);
});

test("with a password, pages redirect to the login and the API refuses", async () => {
  const app = make("open-sesame");
  const home = await app.request("/");
  assert.equal(home.status, 302);
  assert.equal(home.headers.get("location"), "/login");
  for (const path of ["/api/listen", "/api/voices", "/assets/index.js", "/sample-worksheet.pdf"]) assert.equal((await app.request(path)).status, 401);
  assert.equal((await app.request("/api/turn", { method: "POST" })).status, 401);
  for (const path of ["/api/health", "/manifest.webmanifest", "/icons/icon-192.png"]) assert.equal((await app.request(path)).status, 200);
  assert.match(await (await app.request("/login")).text(), /type="password"/);
});

test("only the right password sets a cookie that opens the app", async () => {
  const app = make("open-sesame");
  const wrong = await login(app, "nope");
  assert.equal(wrong.status, 401);
  assert.equal(wrong.headers.get("set-cookie"), null);
  const right = await login(app, "open-sesame");
  assert.equal(right.status, 303);
  const cookie = right.headers.get("set-cookie")!;
  assert.match(cookie, /HttpOnly/);
  assert.ok(!cookie.includes("open-sesame"));
  const pair = cookie.split(";")[0];
  assert.equal((await app.request("/api/listen", { headers: { cookie: pair } })).status, 200);
  assert.equal((await make("changed").request("/api/listen", { headers: { cookie: pair } })).status, 401);
  assert.equal((await app.request("/api/listen", { headers: { cookie: "la_access=forged" } })).status, 401);
});
