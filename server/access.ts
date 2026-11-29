import { createHmac, timingSafeEqual } from "node:crypto";
import type { Context, MiddlewareHandler } from "hono";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie, setCookie } from "hono/cookie";

const COOKIE = "la_access";
const OPEN_PATHS = ["/api/health", "/manifest.webmanifest", "/favicon.png"];

const token = (password: string) => createHmac("sha256", password).update("learnassist-access-v1").digest("hex");

function same(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const page = (wrong: boolean) => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<title>LearnAssist</title>
<style>
:root { color-scheme: light dark }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; font: 17px system-ui, sans-serif; background: Canvas; color: CanvasText }
form { display: grid; gap: 12px; width: min(320px, calc(100vw - 32px)) }
h1 { margin: 0; font-size: 24px }
input, button { font: inherit; padding: 12px; border-radius: 10px; border: 1px solid GrayText }
button { cursor: pointer }
p { margin: 0; color: #c0392b }
</style>
<form method="post" action="/login">
<h1>LearnAssist</h1>
${wrong ? "<p>Wrong password.</p>" : ""}
<input type="password" name="password" placeholder="Password" autocomplete="current-password" autocapitalize="none" required autofocus>
<button>Open</button>
</form>
</html>`;

const html = (c: Context, wrong: boolean) => c.html(page(wrong), wrong ? 401 : 200, { "cache-control": "no-store" });

export function access(password: string | undefined): MiddlewareHandler {
  const gate = new Hono();
  if (password) {
    const expected = token(password);
    gate.get("/login", (c) => html(c, false));
    gate.post("/login", bodyLimit({ maxSize: 4096 }), async (c) => {
      const given = String((await c.req.parseBody()).password ?? "");
      if (!same(token(given), expected)) {
        await new Promise((r) => setTimeout(r, 1000));
        return html(c, true);
      }
      const secure = c.req.header("x-forwarded-proto") === "https" || process.env.NODE_ENV === "production";
      setCookie(c, COOKIE, expected, { httpOnly: true, secure, sameSite: "Lax", path: "/", maxAge: 30 * 24 * 3600 });
      return c.redirect("/", 303);
    });
  }
  return async (c, next) => {
    if (!password) return next();
    const path = c.req.path;
    if (path === "/login") return gate.fetch(c.req.raw);
    if (OPEN_PATHS.includes(path) || path.startsWith("/icons/")) return next();
    if (same(getCookie(c, COOKIE) ?? "", token(password))) return next();
    if (c.req.method === "GET" && (path === "/" || path === "/index.html")) return c.redirect("/login", 302);
    return c.text("unauthorized", 401);
  };
}
