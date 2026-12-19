/**
 * index.ts — Lore Auth Service 入口
 *
 * REST 端点负责浏览器页面、管理 API、JWKS 与兼容登录；原生 gRPC 端点负责 Lore
 * 浏览器会话、Token 交换、权限查询和 ReBAC。两者共享同一数据库与签名密钥。
 */

import { readFileSync } from "fs";

import packageJson from "../package.json";
import { handleAdminPanel } from "./admin-panel";
import { isStandaloneExecutable } from "./build-environment";
import { clientAddress, trustedProxyWarning } from "./client-address";
import { PUBLIC_ADMIN_PASSWORDS, loadConfig } from "./config";
import type { AuthServiceContext } from "./context";
import {
  OWNER_PERMISSIONS,
  approveAuthSession,
  authenticate,
  createRefreshToken,
  createUser,
  deleteUser,
  ensureResource,
  getAuthSession,
  getRefreshTokenByHash,
  getUserById,
  getUserByUsername,
  hashRefreshToken,
  initDb,
  listResourceAccessAssignments,
  listResources,
  listUsers,
  renameResource,
  revokeRefreshToken,
  setUserPassword,
  setUserResourcePermissions,
  type User,
  userCount,
} from "./db";
import {
  loadLoreProto,
  startGrpcServer,
  type RunningGrpcServer,
} from "./grpc-server";
import {
  extractBearerToken,
  generateRefreshToken,
  issueAuthenticationToken,
  issueToken,
  verifyToken,
  type TokenPayload,
} from "./jwt";
import { buildJwks, loadOrGenerateKeys } from "./keys";
import {
  renderInvalidSession,
  renderLoginPage,
  renderLoginSuccess,
} from "./login-page";
import {
  checkLoginAllowed,
  clearLoginFailures,
  loginThrottlePolicy,
  recordLoginFailure,
  recordLoginSuccess,
} from "./login-throttle";

export interface RunningAuthService {
  context: AuthServiceContext;
  http: ReturnType<typeof Bun.serve>;
  grpc: RunningGrpcServer;
  close(): Promise<void>;
}

function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });
}

function html(content: string, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(content, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      ...headers,
    },
  });
}

function errorResponse(
  message: string,
  status = 400,
  headers: Record<string, string> = {},
): Response {
  return json({ error: message }, status, headers);
}

function currentTimeMs(context: AuthServiceContext): number {
  return context.now?.() ?? Date.now();
}

const JSON_BODY_LIMIT_BYTES = 64 * 1024;
const FORM_BODY_LIMIT_BYTES = 16 * 1024;

type BodyParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; reason: "too_large" | "invalid" };

/**
 * 按实际收到的字节数限制请求体，不信任 Content-Length。Chunked 请求没有长度声明，
 * 必须在累计字节超过上限时立即停止读取，否则会先把整个请求放入内存。
 */
async function readBodyWithLimit(
  req: Request,
  limitBytes: number,
): Promise<Uint8Array | "too_large"> {
  const declared = req.headers.get("content-length");
  if (declared !== null && Number(declared) > limitBytes) {
    await req.body?.cancel().catch(() => undefined);
    return "too_large";
  }
  if (!req.body) return new Uint8Array(0);

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limitBytes) {
      await reader.cancel().catch(() => undefined);
      return "too_large";
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function parseJsonBody(req: Request): Promise<BodyParseResult<Record<string, unknown>>> {
  const bytes = await readBodyWithLimit(req, JSON_BODY_LIMIT_BYTES);
  if (bytes === "too_large") return { ok: false, reason: "too_large" };

  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return { ok: false, reason: "invalid" };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, reason: "invalid" };
  }
  return { ok: true, value: value as Record<string, unknown> };
}

function jsonBodyError(reason: "too_large" | "invalid"): Response {
  return reason === "too_large"
    ? errorResponse(
        `Request body is larger than the ${JSON_BODY_LIMIT_BYTES}-byte (${JSON_BODY_LIMIT_BYTES / 1024} KiB) limit`,
        413,
      )
    : errorResponse("Request body must be a JSON object", 400);
}

async function parseFormBody(req: Request): Promise<BodyParseResult<Record<string, string>>> {
  // 浏览器原生登录表单没有文件字段，固定使用 URL 编码。服务端不接受 multipart，
  // 因而无需调用 Bun 已弃用的 `formData()`，也不需要引入流式文件上传解析器。
  const contentType = req.headers
    .get("content-type")
    ?.split(";", 1)[0]
    ?.trim()
    .toLowerCase();
  if (contentType !== "application/x-www-form-urlencoded") {
    return { ok: false, reason: "invalid" };
  }

  const bytes = await readBodyWithLimit(req, FORM_BODY_LIMIT_BYTES);
  if (bytes === "too_large") return { ok: false, reason: "too_large" };
  const encoded = new TextDecoder().decode(bytes);
  return { ok: true, value: Object.fromEntries(new URLSearchParams(encoded)) };
}

async function handleLogin(
  context: AuthServiceContext,
  req: Request,
  address: string,
): Promise<Response> {
  const parsed = await parseJsonBody(req);
  if (!parsed.ok) return jsonBodyError(parsed.reason);
  const body = parsed.value;
  const username = typeof body.username === "string" ? body.username : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!username || !password) return errorResponse("Missing username or password", 400);

  const policy = loginThrottlePolicy(context.config);
  const normalizedUsername = username.trim();
  const nowMs = currentTimeMs(context);
  const gate = checkLoginAllowed(
    context.config.dbPath,
    policy,
    normalizedUsername,
    address,
    nowMs,
  );
  if (!gate.allowed) {
    return errorResponse(
      `Too many failed login attempts. Try again in ${gate.retryAfterSeconds} seconds.`,
      429,
      { "Retry-After": String(gate.retryAfterSeconds) },
    );
  }

  // 复用数据库认证函数的恒定时间哈希比较，同时保持外部错误不可枚举用户。
  const authenticated = authenticate(context.config.dbPath, username, password);
  if (!authenticated) {
    recordLoginFailure(context.config.dbPath, policy, normalizedUsername, address, nowMs);
    return errorResponse("Invalid username or password", 401);
  }
  clearLoginFailures(context.config.dbPath, normalizedUsername, address);
  recordLoginSuccess(context.config.dbPath, policy, authenticated.id, address, nowMs);

  const accessToken = await issueAuthenticationToken(
    context.keys,
    context.config,
    authenticated,
  );
  const refreshToken = generateRefreshToken();
  createRefreshToken(
    context.config.dbPath,
    authenticated.id,
    hashRefreshToken(refreshToken),
    context.config.refreshTokenTtl,
  );

  return json({
    token: accessToken,
    refresh_token: refreshToken,
    token_type: "Bearer",
    expires_in: context.config.tokenTtl,
    refresh_expires_in: context.config.refreshTokenTtl,
    user: {
      id: authenticated.id,
      username: authenticated.username,
      is_admin: authenticated.is_admin === 1,
    },
  });
}

async function handleRefreshToken(
  context: AuthServiceContext,
  req: Request,
): Promise<Response> {
  const parsed = await parseJsonBody(req);
  if (!parsed.ok) return jsonBodyError(parsed.reason);
  const rawRefreshToken =
    typeof parsed.value.refresh_token === "string" ? parsed.value.refresh_token : "";
  if (!rawRefreshToken) return errorResponse("Missing refresh_token", 400);

  const tokenHash = hashRefreshToken(rawRefreshToken);
  const stored = getRefreshTokenByHash(context.config.dbPath, tokenHash);
  if (!stored || stored.revoked_at || new Date(stored.expires_at) < new Date()) {
    return errorResponse("Invalid or expired refresh token", 401);
  }
  const user = getUserById(context.config.dbPath, stored.user_id);
  if (!user) return errorResponse("User not found", 401);

  // Refresh Token rotation：旧 Token 在签发新 Token 前立即失效。
  revokeRefreshToken(context.config.dbPath, tokenHash);
  const accessToken = await issueAuthenticationToken(context.keys, context.config, user);
  const refreshToken = generateRefreshToken();
  createRefreshToken(
    context.config.dbPath,
    user.id,
    hashRefreshToken(refreshToken),
    context.config.refreshTokenTtl,
  );

  return json({
    token: accessToken,
    refresh_token: refreshToken,
    token_type: "Bearer",
    expires_in: context.config.tokenTtl,
    refresh_expires_in: context.config.refreshTokenTtl,
  });
}

type BearerAuthResult =
  | { ok: true; payload: TokenPayload; user: User }
  | { ok: false; message: string };

/**
 * 签名有效只说明 Token 曾由本服务签发，不代表账号仍然存在。这里以 Token 的 `sub`
 * 对应的数据库用户为准，并按 ID 而非用户名查找，避免删除后同名新用户继承旧 Token。
 */
async function authenticateBearer(
  context: AuthServiceContext,
  req: Request,
): Promise<BearerAuthResult> {
  const token = extractBearerToken(req.headers.get("Authorization"));
  if (!token) return { ok: false, message: "Missing Authorization Bearer token" };
  const payload = await verifyToken(context.keys, context.config, token);
  if (!payload || !/^\d+$/.test(payload.sub)) {
    return { ok: false, message: "Token is invalid or expired" };
  }
  const user = getUserById(context.config.dbPath, Number(payload.sub));
  if (!user) return { ok: false, message: "Token is invalid or expired" };
  return { ok: true, payload, user };
}

async function handleMe(context: AuthServiceContext, req: Request): Promise<Response> {
  const auth = await authenticateBearer(context, req);
  if (!auth.ok) return errorResponse(auth.message, 401);
  return json({ user: { ...auth.payload, is_admin: auth.user.is_admin === 1 } });
}

type AdminCheckResult =
  | { ok: true; payload: TokenPayload }
  | { ok: false; status: number; message: string };

async function requireAdmin(
  context: AuthServiceContext,
  req: Request,
): Promise<AdminCheckResult> {
  const auth = await authenticateBearer(context, req);
  if (!auth.ok) return { ok: false, status: 401, message: auth.message };
  if (auth.user.is_admin !== 1) {
    return { ok: false, status: 403, message: "Admin privileges required" };
  }
  return { ok: true, payload: auth.payload };
}

async function handleCreateUser(
  context: AuthServiceContext,
  req: Request,
): Promise<Response> {
  const check = await requireAdmin(context, req);
  if (!check.ok) return errorResponse(check.message, check.status);
  const parsed = await parseJsonBody(req);
  if (!parsed.ok) return jsonBodyError(parsed.reason);
  const body = parsed.value;
  const username = typeof body.username === "string" ? body.username : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!username || !password) return errorResponse("Missing username or password", 400);
  try {
    const user = createUser(
      context.config.dbPath,
      username,
      password,
      body.is_admin === true,
    );
    return json(
      {
        id: user.id,
        username: user.username,
        is_admin: user.is_admin === 1,
        created_at: user.created_at,
      },
      201,
    );
  } catch (error) {
    return errorResponse(error instanceof Error ? error.message : "User could not be created", 409);
  }
}

async function handleListUsers(
  context: AuthServiceContext,
  req: Request,
): Promise<Response> {
  const check = await requireAdmin(context, req);
  if (!check.ok) return errorResponse(check.message, check.status);
  return json({
    users: listUsers(context.config.dbPath).map((user) => ({
      id: user.id,
      username: user.username,
      is_admin: user.is_admin === 1,
      created_at: user.created_at,
    })),
  });
}

async function handleDeleteUser(
  context: AuthServiceContext,
  req: Request,
  username: string,
): Promise<Response> {
  const check = await requireAdmin(context, req);
  if (!check.ok) return errorResponse(check.message, check.status);
  if (check.payload.preferred_username === username) {
    return errorResponse("Cannot delete yourself", 400);
  }
  if (!deleteUser(context.config.dbPath, username)) {
    return errorResponse(`User '${username}' not found`, 404);
  }
  return json({ deleted: username });
}

async function handleListResources(
  context: AuthServiceContext,
  req: Request,
): Promise<Response> {
  const check = await requireAdmin(context, req);
  if (!check.ok) return errorResponse(check.message, check.status);
  return json({
    resources: listResources(context.config.dbPath),
    assignments: listResourceAccessAssignments(context.config.dbPath),
  });
}

async function handleCreateResource(
  context: AuthServiceContext,
  req: Request,
): Promise<Response> {
  const check = await requireAdmin(context, req);
  if (!check.ok) return errorResponse(check.message, check.status);
  const parsed = await parseJsonBody(req);
  if (!parsed.ok) return jsonBodyError(parsed.reason);
  const body = parsed.value;
  const resourceId = typeof body.resource_id === "string" ? body.resource_id.trim() : "";
  const resourceName =
    typeof body.resource_name === "string" ? body.resource_name.trim() : resourceId;
  if (!/^urc-[0-9a-fA-F]{32}$/.test(resourceId)) {
    return errorResponse("resource_id must be urc-<32 hexadecimal repository id>", 400);
  }
  const resource = ensureResource(context.config.dbPath, resourceId, resourceName);
  return json(resource, 201);
}

async function handleRenameResource(
  context: AuthServiceContext,
  req: Request,
  resourceId: string,
): Promise<Response> {
  const check = await requireAdmin(context, req);
  if (!check.ok) return errorResponse(check.message, check.status);
  const parsed = await parseJsonBody(req);
  if (!parsed.ok) return jsonBodyError(parsed.reason);
  const resourceName =
    typeof parsed.value.resource_name === "string" ? parsed.value.resource_name.trim() : "";
  if (!resourceName) {
    return errorResponse("resource_name is required", 400);
  }
  const updated = renameResource(context.config.dbPath, resourceId, resourceName);
  if (!updated) return errorResponse("Resource was not found", 404);
  return json(updated);
}

async function handleSetResourceAccess(
  context: AuthServiceContext,
  req: Request,
  resourceId: string,
  username: string,
): Promise<Response> {
  const check = await requireAdmin(context, req);
  if (!check.ok) return errorResponse(check.message, check.status);
  const resource = listResources(context.config.dbPath).find(
    (item) => item.resource_id === resourceId,
  );
  const user = getUserByUsername(context.config.dbPath, username);
  if (!resource || !user) return errorResponse("Resource or user was not found", 404);
  const parsed = await parseJsonBody(req);
  if (!parsed.ok) return jsonBodyError(parsed.reason);
  const requested = Array.isArray(parsed.value.permissions)
    ? parsed.value.permissions.filter((item): item is string => typeof item === "string")
    : [];
  const allowed = new Set<string>(OWNER_PERMISSIONS);
  if (requested.some((permission) => !allowed.has(permission))) {
    // 错误信息直接由白名单拼出，避免新增权限时遗漏更新这段提示。
    return errorResponse(
      `permissions may only contain ${[...OWNER_PERMISSIONS].join(", ")}`,
      400,
    );
  }
  setUserResourcePermissions(context.config.dbPath, user.id, resourceId, requested);
  return json({ resource_id: resourceId, username, permissions: requested });
}

async function handleBrowserSessionApproval(
  context: AuthServiceContext,
  req: Request,
  address: string,
): Promise<Response> {
  const parsed = await parseFormBody(req);
  if (!parsed.ok && parsed.reason === "too_large") {
    return html(
      renderInvalidSession({
        en: `The login form is larger than ${FORM_BODY_LIMIT_BYTES / 1024} KiB. Return to Lore Client and try again.`,
        zh: `登录表单超过 ${FORM_BODY_LIMIT_BYTES / 1024} KiB 限制，请返回 Lore Client 重试。`,
      }),
      413,
    );
  }
  const body: Record<string, string | undefined> = parsed.ok ? parsed.value : {};
  const sessionCode = body.session_code ?? "";
  const clientState = body.client_state ?? "";
  const username = body.username?.trim() ?? "";
  const password = body.password ?? "";
  if (!sessionCode || !clientState || !username || !password) {
    return html(
      renderInvalidSession({
        en: "Required authentication fields are missing. Return to Lore Client and try again.",
        zh: "认证请求缺少必要字段，请返回 Lore Client 重试。",
      }),
      400,
    );
  }

  const policy = loginThrottlePolicy(context.config);
  const nowMs = currentTimeMs(context);
  const gate = checkLoginAllowed(context.config.dbPath, policy, username, address, nowMs);
  if (!gate.allowed) {
    return html(
      renderLoginPage({
        sessionCode,
        clientState,
        error: tooManyAttemptsMessage(gate.retryAfterSeconds),
      }),
      429,
      { "Retry-After": String(gate.retryAfterSeconds) },
    );
  }

  const result = approveAuthSession(
    context.config.dbPath,
    clientState,
    sessionCode,
    username,
    password,
    context.config.authSessionMaxAttempts,
    context.config.authSessionLockSeconds,
  );
  if (result.ok) {
    clearLoginFailures(context.config.dbPath, username, address);
    recordLoginSuccess(context.config.dbPath, policy, result.user.id, address, nowMs);
    return html(renderLoginSuccess(result.user.username));
  }
  if (result.credentialChecked) {
    recordLoginFailure(context.config.dbPath, policy, username, address, nowMs);
  }

  if (result.reason === "invalid_session" || result.reason === "expired") {
    return html(renderInvalidSession(), 410);
  }
  if (result.reason === "locked") {
    const retryAfterSeconds = result.retryAfterSeconds ?? context.config.authSessionLockSeconds;
    return html(
      renderLoginPage({
        sessionCode,
        clientState,
        error: tooManyAttemptsMessage(retryAfterSeconds),
      }),
      429,
      { "Retry-After": String(retryAfterSeconds) },
    );
  }
  return html(
    renderLoginPage({
      sessionCode,
      clientState,
      error: {
        en: "The username or password is incorrect.",
        zh: "用户名或密码不正确。",
      },
    }),
    401,
  );
}

function tooManyAttemptsMessage(retryAfterSeconds: number): { en: string; zh: string } {
  return {
    en: `Too many attempts. Try again in ${retryAfterSeconds} seconds.`,
    zh: `尝试次数过多，请在 ${retryAfterSeconds} 秒后重试。`,
  };
}

/**
 * 创建无状态 HTTP 请求处理器。
 *
 * 单独导出是为了让浏览器登录流程可在不占用真实端口的情况下完成集成测试；生产环境仍由
 * `startAuthService` 将它挂载到 Bun HTTP/HTTPS 服务。
 */
export function createHttpHandler(context: AuthServiceContext) {
  let proxyWarningIssued = false;
  return async (req: Request, peerAddress: string | null = null): Promise<Response> => {
    const url = new URL(req.url);
    const path = url.pathname;
    const method = req.method.toUpperCase();
    if (!proxyWarningIssued) {
      const warning = trustedProxyWarning(req, peerAddress, context.config.trustedProxyCount);
      if (warning) {
        proxyWarningIssued = true;
        console.warn(warning);
      }
    }
    const address = clientAddress(req, peerAddress, context.config.trustedProxyCount);

    try {
      if (path === "/.well-known/jwks.json" && method === "GET") return json(context.jwks);
      if (path === "/health_check" && method === "GET") {
        return json({
          status: "ok",
          service: "lore-auth",
          keys: context.jwks.keys.length,
          grpc_port: context.config.grpcPort,
        });
      }
      if (path === "/auth/login" && method === "POST") {
        return handleLogin(context, req, address);
      }
      if (path === "/auth/refresh" && method === "POST") {
        return handleRefreshToken(context, req);
      }
      if (path === "/auth/me" && method === "GET") return handleMe(context, req);

      if (path === "/login" && method === "GET") {
        const sessionCode = url.searchParams.get("session_code") ?? "";
        const clientState = url.searchParams.get("client_state") ?? "";
        if (!getAuthSession(context.config.dbPath, clientState, sessionCode)) {
          return html(renderInvalidSession(), 410);
        }
        return html(renderLoginPage({ sessionCode, clientState }));
      }
      if (path === "/auth/session/approve" && method === "POST") {
        return handleBrowserSessionApproval(context, req, address);
      }

      if (path === "/admin" && method === "GET") return handleAdminPanel();
      if (path === "/admin/users" && method === "POST") {
        return handleCreateUser(context, req);
      }
      if (path === "/admin/users" && method === "GET") return handleListUsers(context, req);
      if (path.startsWith("/admin/users/") && method === "DELETE") {
        return handleDeleteUser(
          context,
          req,
          decodeURIComponent(path.slice("/admin/users/".length)),
        );
      }
      if (path === "/admin/resources" && method === "GET") {
        return handleListResources(context, req);
      }
      if (path === "/admin/resources" && method === "POST") {
        return handleCreateResource(context, req);
      }

      const resourceMatch = path.match(/^\/admin\/resources\/([^/]+)$/);
      if (resourceMatch && method === "PATCH") {
        return handleRenameResource(context, req, decodeURIComponent(resourceMatch[1]));
      }

      const assignmentMatch = path.match(
        /^\/admin\/resources\/([^/]+)\/users\/([^/]+)$/,
      );
      if (assignmentMatch && method === "PUT") {
        return handleSetResourceAccess(
          context,
          req,
          decodeURIComponent(assignmentMatch[1]),
          decodeURIComponent(assignmentMatch[2]),
        );
      }

      return errorResponse("Not Found", 404);
    } catch (error) {
      console.error("[http] Request failed", error);
      return errorResponse("Internal error", 500);
    }
  };
}

export async function createAuthServiceContext(): Promise<AuthServiceContext> {
  const config = loadConfig();
  initDb(config.dbPath);
  const keys = await loadOrGenerateKeys(config.keyDir, config.keyAlg);
  const jwks = await buildJwks(keys);
  return { config, keys, jwks };
}

/**
 * 空数据库首次启动时创建管理员。之后若管理员仍使用公开的内置或占位符密码，则替换为当前
 * ADMIN_PASSWORD 并撤销其 Refresh Token；部署方设置的自定义密码永远不会被启动流程覆盖。
 */
function ensureBootstrapAdmin(context: AuthServiceContext): void {
  const { dbPath, adminUsername, adminPassword } = context.config;
  if (userCount(dbPath) === 0) {
    createUser(dbPath, adminUsername, adminPassword, true);
    console.log(`[bootstrap] Admin user created: ${adminUsername}`);
    return;
  }
  if (PUBLIC_ADMIN_PASSWORDS.includes(adminPassword)) return;
  const admin = getUserByUsername(dbPath, adminUsername);
  if (!admin) return;
  const usesPublicPassword = PUBLIC_ADMIN_PASSWORDS.some(
    (candidate) => authenticate(dbPath, adminUsername, candidate) !== null,
  );
  if (!usesPublicPassword) return;
  setUserPassword(dbPath, admin.id, adminPassword);
  console.log(`[bootstrap] Replaced the public default password of admin user ${adminUsername}`);
}

export async function startAuthService(
  context?: AuthServiceContext,
): Promise<RunningAuthService> {
  const resolvedContext = context ?? (await createAuthServiceContext());
  ensureBootstrapAdmin(resolvedContext);

  const grpc = await startGrpcServer(resolvedContext);
  const tls =
    resolvedContext.config.tlsCertFile && resolvedContext.config.tlsKeyFile
      ? {
          cert: readFileSync(resolvedContext.config.tlsCertFile),
          key: readFileSync(resolvedContext.config.tlsKeyFile),
        }
      : undefined;
  const handle = createHttpHandler(resolvedContext);
  const http = Bun.serve({
    hostname: resolvedContext.config.host,
    port: resolvedContext.config.port,
    tls,
    fetch: (req, server) => handle(req, server.requestIP(req)?.address ?? null),
  });

  return {
    context: resolvedContext,
    http,
    grpc,
    async close() {
      http.stop(true);
      await grpc.close();
    },
  };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  // 版本查询必须在加载配置、创建数据库和生成密钥之前返回，便于 CI 对编译产物执行
  // 无副作用的冒烟检查，也方便运维人员确认当前部署的二进制版本。
  if (args.includes("--version") || args.includes("-v")) {
    console.log(packageJson.version);
    return;
  }

  // 该诊断命令专门供发布流水线验证单文件产物：它会真实解析所有嵌入的 Proto，
  // 但不会创建数据库、密钥或监听端口，因此可安全地在任意临时目录运行。
  if (args.includes("--check-embedded-protos")) {
    if (!isStandaloneExecutable) {
      throw new Error("--check-embedded-protos requires a standalone executable");
    }
    const loaded = loadLoreProto();
    console.log(
      JSON.stringify({
        status: "ok",
        embedded_file_count: Bun.embeddedFiles.length,
        auth_service: Boolean(loaded.authService),
        rebac_service: Boolean(loaded.rebacService),
        user_service: Boolean(loaded.userService),
        repository_registry_service: Boolean(loaded.repositoryRegistryService),
      }),
    );
    return;
  }

  // Lightweight health check for minimal container runtime images without the full Bun CLI.
  if (args.includes("--healthcheck")) {
    const url = process.env.HEALTHCHECK_URL?.trim() || "http://localhost:8080/health_check";
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(4000) });
      process.exit(response.ok ? 0 : 1);
    } catch {
      process.exit(1);
    }
  }

  const context = await createAuthServiceContext();
  const tokenFor = args.find((argument) => argument.startsWith("--token-for="));

  if (
    context.config.allowInsecureDefaultAdminPassword &&
    PUBLIC_ADMIN_PASSWORDS.includes(context.config.adminPassword)
  ) {
    console.warn(
      "[security] ALLOW_INSECURE_DEFAULT_ADMIN_PASSWORD is enabled with a publicly documented administrator password. Use it only for local development.",
    );
  }
  ensureBootstrapAdmin(context);

  if (tokenFor) {
    const username = tokenFor.slice("--token-for=".length);
    const user = getUserByUsername(context.config.dbPath, username);
    if (!user) throw new Error(`User '${username}' not found`);
    console.log(await issueToken(context.keys, context.config, String(user.id), {
      username: user.username,
      is_admin: user.is_admin === 1,
    }));
    return;
  }

  const service = await startAuthService(context);
  const grpcScheme = service.grpc.secure ? "https" : "http";
  console.log(`
Lore Auth Service started
  HTTP:        ${context.config.publicBaseUrl}
  gRPC:        ${grpcScheme}://${context.config.grpcHost}:${service.grpc.port}
  JWKS:        ${context.config.publicBaseUrl}/.well-known/jwks.json
  Browser:     ${context.config.publicBaseUrl}/login
  Admin Panel: ${context.config.publicBaseUrl}/admin
  Issuer:      ${context.config.issuer}
  Audience:    ${context.config.audience.join(", ")}
  Database:    ${context.config.dbPath}
  Proxies:     TRUSTED_PROXY_COUNT=${context.config.trustedProxyCount}
`);
  if (!service.grpc.secure) {
    console.warn(
      "[security] gRPC is running without TLS. Current Lore clients require a trusted HTTPS auth endpoint.",
    );
  }

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log("[shutdown] Stopping Lore Auth Service");
    await service.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

// Bun Compile 打包后 `import.meta.main` 可能为 false，因此独立可执行程序必须通过
// 编译期常量显式进入主函数；普通源码执行仍使用 Bun 原生的入口判断。
if (import.meta.main || isStandaloneExecutable) {
  main().catch((error) => {
    console.error("Fatal:", error);
    process.exit(1);
  });
}
