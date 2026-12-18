/**
 * config.ts — Load configuration from environment variables with defaults
 */

export interface AppConfig {
  host: string;
  port: number;
  grpcHost: string;
  grpcPort: number;
  issuer: string;
  audience: string[];
  publicBaseUrl: string;
  environment: string;
  tokenTtl: number;
  refreshTokenTtl: number;
  authSessionTtl: number;
  authSessionMaxAttempts: number;
  authSessionLockSeconds: number;
  loginMaxFailuresPerUserIp: number;
  loginMaxFailuresPerIp: number;
  loginMaxFailingIpsPerAccount: number;
  loginLockBaseSeconds: number;
  loginLockMaxSeconds: number;
  loginRecentSuccessSeconds: number;
  trustedProxyCount: number;
  keyDir: string;
  dbPath: string;
  adminUsername: string;
  adminPassword: string;
  allowInsecureDefaultAdminPassword: boolean;
  keyAlg: string;
  tlsCertFile: string | null;
  tlsKeyFile: string | null;
}

/**
 * 旧版本的内置管理员密码以及示例文件中的占位符都公开可见，因此它们只能在显式开发模式下
 * 使用；启动时若数据库中的管理员仍是其中之一，会被替换为配置的 ADMIN_PASSWORD。
 */
export const BUILT_IN_ADMIN_PASSWORD = "changeme";
export const PUBLIC_ADMIN_PASSWORDS: readonly string[] = [
  BUILT_IN_ADMIN_PASSWORD,
  "replace-with-a-long-random-password",
];

function env(key: string, fallback: string): string {
  return process.env[key]?.trim() || fallback;
}

function envInt(key: string, fallback: number): number {
  const raw = process.env[key]?.trim();
  if (!raw) return fallback;
  const n = parseInt(raw, 10);
  return isNaN(n) ? fallback : n;
}

/**
 * 将逗号分隔的环境变量解析为稳定列表。Lore 会把 JWT `aud` 同时用于服务端
 * 验签和客户端防泄漏校验，因此这里拒绝空项，避免产生看似可用但无法投递的 Token。
 */
function envList(key: string, fallback: string[]): string[] {
  const value = process.env[key]?.trim();
  if (!value) return fallback;
  const items = value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  return items.length > 0 ? [...new Set(items)] : fallback;
}

function envOptional(key: string): string | null {
  return process.env[key]?.trim() || null;
}

function assertPositive(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
}

function assertNonNegative(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative integer`);
  }
}

function assertAdminPassword(config: AppConfig): void {
  if (!config.adminPassword) {
    throw new Error(
      "ADMIN_PASSWORD must be set. It is used only when the administrator is first created or when the built-in default is replaced.",
    );
  }
  const usesPublicPassword = PUBLIC_ADMIN_PASSWORDS.includes(config.adminPassword);
  if (usesPublicPassword && !config.allowInsecureDefaultAdminPassword) {
    throw new Error(
      "ADMIN_PASSWORD must not be a publicly documented value. Choose a unique password, or set ALLOW_INSECURE_DEFAULT_ADMIN_PASSWORD=true for local development only.",
    );
  }
  if (config.adminPassword.length < 8) {
    throw new Error("ADMIN_PASSWORD must contain at least 8 characters");
  }
}

function assertHttpUrl(name: string, value: string): void {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${name} must be an absolute HTTP or HTTPS URL`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`${name} must use HTTP or HTTPS`);
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error(`${name} must not contain credentials, query, or fragment`);
  }
}

export function loadConfig(): AppConfig {
  const issuer = env("JWT_ISSUER", "http://localhost:8080").replace(/\/+$/, "");
  const allowInsecureDefaultAdminPassword =
    env("ALLOW_INSECURE_DEFAULT_ADMIN_PASSWORD", "false") === "true";
  const config: AppConfig = {
    host: env("HOST", "0.0.0.0"),
    port: envInt("PORT", 8080),
    grpcHost: env("GRPC_HOST", "0.0.0.0"),
    grpcPort: envInt("GRPC_PORT", 50051),
    issuer,
    // Lore 0.11.0+ 要求 aud 为 https URL 或含点号的域名/IP；127.0.0.1 仅用于本机开发，真实部署必须显式填写 Lore Server 域名或 IP。
    audience: envList("JWT_AUDIENCE", ["127.0.0.1"]),
    publicBaseUrl: env("PUBLIC_BASE_URL", issuer).replace(/\/+$/, ""),
    environment: env("LORE_ENVIRONMENT", "local"),
    // 默认保持登录 10 天；部署方仍可通过 TOKEN_TTL 按需缩短或延长。
    tokenTtl: envInt("TOKEN_TTL", 10 * 24 * 60 * 60),
    refreshTokenTtl: envInt("REFRESH_TOKEN_TTL", 7 * 24 * 60 * 60),
    // Lore 当前最多轮询 150 秒，默认 5 分钟为浏览器操作留出余量。
    authSessionTtl: envInt("AUTH_SESSION_TTL", 300),
    authSessionMaxAttempts: envInt("AUTH_SESSION_MAX_ATTEMPTS", 5),
    authSessionLockSeconds: envInt("AUTH_SESSION_LOCK_SECONDS", 60),
    // 登录失败节流按（用户名, IP）、IP、账号三个维度计数；数值为 0 时关闭对应维度。
    loginMaxFailuresPerUserIp: envInt("LOGIN_MAX_FAILURES_PER_USER_IP", 5),
    loginMaxFailuresPerIp: envInt("LOGIN_MAX_FAILURES_PER_IP", 100),
    loginMaxFailingIpsPerAccount: envInt("LOGIN_MAX_FAILING_IPS_PER_ACCOUNT", 50),
    loginLockBaseSeconds: envInt("LOGIN_LOCK_BASE_SECONDS", 60),
    loginLockMaxSeconds: envInt("LOGIN_LOCK_MAX_SECONDS", 900),
    // 账号级锁定不阻止近期在该账号上成功登录过的来源；默认 30 天，0 表示关闭此豁免。
    loginRecentSuccessSeconds: envInt("LOGIN_RECENT_SUCCESS_SECONDS", 30 * 24 * 60 * 60),
    // 须与实际部署的可信反向代理层数一致；设置过大时，客户端可伪造 X-Forwarded-For 绕过按 IP 的限制。
    trustedProxyCount: envInt("TRUSTED_PROXY_COUNT", 0),
    keyDir: env("KEY_DIR", "./keys"),
    dbPath: env("DB_PATH", "./lore-auth.db"),
    adminUsername: env("ADMIN_USERNAME", "admin"),
    adminPassword: env(
      "ADMIN_PASSWORD",
      allowInsecureDefaultAdminPassword ? BUILT_IN_ADMIN_PASSWORD : "",
    ),
    allowInsecureDefaultAdminPassword,
    keyAlg: "RS256",
    tlsCertFile: envOptional("TLS_CERT_FILE"),
    tlsKeyFile: envOptional("TLS_KEY_FILE"),
  };
  assertPositive("PORT", config.port);
  assertPositive("GRPC_PORT", config.grpcPort);
  assertPositive("TOKEN_TTL", config.tokenTtl);
  assertPositive("REFRESH_TOKEN_TTL", config.refreshTokenTtl);
  assertPositive("AUTH_SESSION_TTL", config.authSessionTtl);
  assertPositive("AUTH_SESSION_MAX_ATTEMPTS", config.authSessionMaxAttempts);
  assertPositive("AUTH_SESSION_LOCK_SECONDS", config.authSessionLockSeconds);
  assertNonNegative("LOGIN_MAX_FAILURES_PER_USER_IP", config.loginMaxFailuresPerUserIp);
  assertNonNegative("LOGIN_MAX_FAILURES_PER_IP", config.loginMaxFailuresPerIp);
  assertNonNegative("LOGIN_MAX_FAILING_IPS_PER_ACCOUNT", config.loginMaxFailingIpsPerAccount);
  if (config.loginMaxFailingIpsPerAccount === 1) {
    throw new Error(
      "LOGIN_MAX_FAILING_IPS_PER_ACCOUNT must be 0 or at least 2; with 1, a single failed attempt from one address would lock the account for everyone",
    );
  }
  assertPositive("LOGIN_LOCK_BASE_SECONDS", config.loginLockBaseSeconds);
  assertPositive("LOGIN_LOCK_MAX_SECONDS", config.loginLockMaxSeconds);
  if (config.loginLockMaxSeconds < config.loginLockBaseSeconds) {
    throw new Error("LOGIN_LOCK_MAX_SECONDS must not be smaller than LOGIN_LOCK_BASE_SECONDS");
  }
  assertNonNegative("LOGIN_RECENT_SUCCESS_SECONDS", config.loginRecentSuccessSeconds);
  assertNonNegative("TRUSTED_PROXY_COUNT", config.trustedProxyCount);
  assertHttpUrl("JWT_ISSUER", config.issuer);
  assertHttpUrl("PUBLIC_BASE_URL", config.publicBaseUrl);
  if (Boolean(config.tlsCertFile) !== Boolean(config.tlsKeyFile)) {
    throw new Error("TLS_CERT_FILE and TLS_KEY_FILE must be configured together");
  }
  assertAdminPassword(config);
  return config;
}
