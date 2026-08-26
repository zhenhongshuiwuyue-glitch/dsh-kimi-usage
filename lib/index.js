// dsh-kimi-usage — host face
//
// 职责（全部进程内、可逆）：
// 1. 读取本地 Kimi Code CLI 的 OAuth 凭据（~/.kimi-code/credentials/kimi-code.json，
//    兼容旧路径 ~/.kimi/credentials/kimi-code.json），与本地 `kimi` CLI 看到的一致。
// 2. access_token 有效期仅 15 分钟，临期时自动用 refresh_token 刷新
//    （POST https://auth.kimi.com/api/oauth/token），并原子写回凭据文件，
//    与 Kimi Code CLI 自身的行为一致；refresh_token 轮换也会一并保存。
// 3. GET https://api.kimi.com/coding/v1/usages 查询订阅用量：
//    limits[0].detail → 5 小时滚动窗口；usage → 每周配额；user.membership → 会员等级。
// 4. 60 秒内存缓存；注册 /dsh-kimi-usage/status HTTP route 供 client 轮询，
//    支持 ?refresh=1 强制刷新（会穿透缓存重新查接口）。

import { readFile, writeFile, rename } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const inject = ["webServer"];

const CLIENT_ID = "17e5f671-d194-4dfb-9706-5516cb48c098";
const TOKEN_URL = "https://auth.kimi.com/api/oauth/token";
const USAGE_URL = "https://api.kimi.com/coding/v1/usages";
const CACHE_TTL_MS = 60 * 1000;
const REFRESH_BUFFER_S = 60; // 距过期不足 60 秒即刷新
const HTTP_TIMEOUT_MS = 15000;

function candidateCredPaths() {
  const home = homedir();
  return [
    join(home, ".kimi-code", "credentials", "kimi-code.json"),
    join(home, ".kimi", "credentials", "kimi-code.json"),
  ];
}

function toNum(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return n === n ? n : null;
}

// 对齐 cc-switch / Kimi Code：utilization = used / limit * 100（已用百分比）
function makeTier(detail) {
  if (!detail || typeof detail !== "object") return null;
  const limit = toNum(detail.limit);
  const remaining = toNum(detail.remaining);
  let used = toNum(detail.used);
  if (used === null && limit !== null && remaining !== null) used = Math.max(limit - remaining, 0);
  const utilization = limit !== null && limit > 0 && used !== null ? (used / limit) * 100 : null;
  return {
    limit,
    used,
    remaining,
    utilization,
    resetsAt: typeof detail.resetTime === "string" ? detail.resetTime : null,
  };
}

function writeJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(payload);
}

function isLoopbackHostname(hostname) {
  if (hostname === "localhost" || hostname === "::1" || hostname === "[::1]") return true;
  const parts = hostname.split(".");
  if (parts.length !== 4 || parts[0] !== "127") return false;
  return parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}

// 同源/本机请求防护：拒绝跨站读取用量，只放行 loopback 同源请求。
function isTrusted(req) {
  const host = req.headers.host;
  if (!host) return false;
  const hostname = host.split(":")[0];
  if (!isLoopbackHostname(hostname)) return false;
  if (req.headers["sec-fetch-site"] === "cross-site") return false;
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

async function fetchJson(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS);
  try {
    const resp = await fetch(url, { ...options, signal: controller.signal });
    const text = await resp.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      // 保留原始文本用于报错
    }
    return { status: resp.status, body, text };
  } finally {
    clearTimeout(timer);
  }
}

function apply(ctx) {
  let refreshPromise = null;
  const cache = { fetchedAt: 0, status: null };

  async function readCredentials() {
    for (const p of candidateCredPaths()) {
      try {
        let raw = await readFile(p, "utf8");
        // 容忍 UTF-8 BOM（某些工具写出的凭据文件带 BOM，JSON.parse 会报错）。
        if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);
        const cred = JSON.parse(raw);
        if (cred && typeof cred.access_token === "string" && cred.access_token) {
          return { path: p, cred };
        }
      } catch {
        // 尝试下一个候选路径
      }
    }
    return null;
  }

  async function persistCredentials(path, cred) {
    const tmp = path + ".tmp-dsh-kimi-usage";
    await writeFile(tmp, JSON.stringify(cred, null, 2) + "\n", "utf8");
    await rename(tmp, path);
  }

  // 刷新 access_token（single-flight：并发请求共享同一次刷新）。
  async function refreshToken(entry, retried) {
    const { path, cred } = entry;
    if (typeof cred.refresh_token !== "string" || !cred.refresh_token) {
      throw new Error("凭据缺少 refresh_token，请在终端运行 kimi 重新登录");
    }
    const resp = await fetchJson(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: CLIENT_ID,
        grant_type: "refresh_token",
        refresh_token: cred.refresh_token,
      }).toString(),
    });
    if (resp.status === 401 || resp.status === 403 || (resp.status === 400 && !retried)) {
      // refresh_token 是轮换的：本地 kimi CLI 可能刚刷新过并写回了新 token。
      // 重读一次凭据文件，若 refresh_token 变了就用新的重试一次。
      if (!retried) {
        const fresh = await readCredentials();
        if (fresh && fresh.cred.refresh_token && fresh.cred.refresh_token !== cred.refresh_token) {
          return refreshToken(fresh, true);
        }
      }
      throw new Error("refresh_token 已被拒绝（" + resp.status + "），请在终端运行 kimi 重新登录");
    }
    if (resp.status !== 200 || !resp.body || typeof resp.body.access_token !== "string") {
      const msg = resp.body && resp.body.error_description ? String(resp.body.error_description) : "HTTP " + resp.status;
      throw new Error("刷新 token 失败：" + msg);
    }
    const next = {
      ...cred,
      access_token: resp.body.access_token,
      refresh_token:
        typeof resp.body.refresh_token === "string" && resp.body.refresh_token
          ? resp.body.refresh_token
          : cred.refresh_token,
      expires_at:
        Math.floor(Date.now() / 1000) + (typeof resp.body.expires_in === "number" ? resp.body.expires_in : 900),
      scope: typeof resp.body.scope === "string" ? resp.body.scope : cred.scope,
      token_type: typeof resp.body.token_type === "string" ? resp.body.token_type : cred.token_type || "Bearer",
    };
    try {
      await persistCredentials(path, next);
    } catch (error) {
      console.error("dsh-kimi-usage: persist refreshed credentials failed", error);
    }
    return { path, cred: next };
  }

  // 拿到一个保证未过期的 access_token。
  async function ensureToken() {
    const entry = await readCredentials();
    if (!entry) {
      throw new Error("未找到 Kimi Code 凭据（~/.kimi-code/credentials/kimi-code.json），请先在本机登录 Kimi Code CLI");
    }
    const nowS = Math.floor(Date.now() / 1000);
    const expiresAt = toNum(entry.cred.expires_at);
    if (expiresAt !== null && expiresAt - nowS > REFRESH_BUFFER_S) return entry;
    if (!refreshPromise) {
      refreshPromise = refreshToken(entry).finally(() => {
        refreshPromise = null;
      });
    }
    return refreshPromise;
  }

  async function queryUsage(forceRefreshed) {
    let entry = await ensureToken();
    let resp = await fetchJson(USAGE_URL, {
      headers: {
        authorization: "Bearer " + entry.cred.access_token,
        accept: "application/json",
        "user-agent": "KimiCLI/1.5",
      },
    });
    // 401 时强制刷新一次重试（凭据文件可能被其他进程刷新过等边界情况）。
    if (resp.status === 401 && !forceRefreshed) {
      if (!refreshPromise) {
        refreshPromise = refreshToken(entry).finally(() => {
          refreshPromise = null;
        });
      }
      entry = await refreshPromise;
      resp = await fetchJson(USAGE_URL, {
        headers: {
          authorization: "Bearer " + entry.cred.access_token,
          accept: "application/json",
          "user-agent": "KimiCLI/1.5",
        },
      });
    }
    if (resp.status !== 200 || !resp.body) {
      const msg =
        resp.body && resp.body.message
          ? String(resp.body.message)
          : resp.body && resp.body.code
            ? String(resp.body.code)
            : "HTTP " + resp.status;
      throw new Error("用量接口返回错误：" + msg);
    }

    const body = resp.body;
    const firstLimit = Array.isArray(body.limits) && body.limits.length ? body.limits[0] : null;
    const fiveHour = firstLimit && firstLimit.detail ? makeTier(firstLimit.detail) : null;
    const weekly = makeTier(body.usage);
    if (!fiveHour && !weekly) throw new Error("响应缺少 usage/limits 字段");

    return {
      fiveHour,
      weekly,
      membership:
        body.user && body.user.membership && typeof body.user.membership.level === "string"
          ? body.user.membership.level
          : null,
      region: body.user && typeof body.user.region === "string" ? body.user.region : null,
      parallelLimit: body.parallel ? toNum(body.parallel.limit) : null,
      subType: typeof body.subType === "string" ? body.subType : null,
    };
  }

  async function getStatus(force) {
    const now = Date.now();
    if (!force && cache.status && cache.status.ok && now - cache.fetchedAt < CACHE_TTL_MS) {
      return { ...cache.status, cached: true };
    }
    try {
      const result = await queryUsage(false);
      const status = {
        ok: true,
        ...result,
        queriedAt: now,
        error: null,
      };
      cache.fetchedAt = now;
      cache.status = status;
      return { ...status, cached: false };
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      // 查询失败时若有旧缓存则降级返回旧数据并附带错误。
      if (cache.status && cache.status.ok) {
        return { ...cache.status, cached: true, stale: true, error: message };
      }
      return { ok: false, error: message, queriedAt: now };
    }
  }

  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: "exact",
        path: "/dsh-kimi-usage/status",
        handler: async (req, res) => {
          if (!isTrusted(req)) {
            writeJson(res, 403, { ok: false, error: "forbidden" });
            return;
          }
          try {
            const url = new URL(req.url ?? "/", "http://dsh.internal");
            const force = url.searchParams.get("refresh") === "1";
            writeJson(res, 200, await getStatus(force));
          } catch (error) {
            writeJson(res, 500, { ok: false, error: error && error.message ? error.message : String(error) });
          }
        },
      }),
    "dsh-kimi-usage: /dsh-kimi-usage/status route",
  );
}

export { apply, inject, toNum, makeTier };
