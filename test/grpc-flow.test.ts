import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  Metadata,
  credentials,
  loadPackageDefinition,
  type Client,
  type ServiceClientConstructor,
} from "@grpc/grpc-js";
import { loadSync } from "@grpc/proto-loader";
import { generateKeyPair } from "jose";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

import type { AppConfig } from "../src/config";
import type { AuthServiceContext } from "../src/context";
import {
  approveAuthSession,
  closeDb,
  createUser,
} from "../src/db";
import { startGrpcServer, type RunningGrpcServer } from "../src/grpc-server";
import { verifyToken } from "../src/jwt";
import type { KeyMaterial } from "../src/keys";

type DynamicClient = Client & Record<string, Function>;

const directory = mkdtempSync(join(tmpdir(), "lore-auth-grpc-"));
const dbPath = join(directory, "auth.db");
let context: AuthServiceContext;
let running: RunningGrpcServer;
let authClient: DynamicClient;
let rebacClient: DynamicClient;

function call<Response>(
  client: DynamicClient,
  method: string,
  request: Record<string, unknown>,
  token?: string,
): Promise<Response> {
  const metadata = new Metadata();
  if (token) metadata.set("authorization", `Bearer ${token}`);
  return new Promise((resolve, reject) => {
    client[method](request, metadata, (error: Error | null, response: Response) => {
      if (error) reject(error);
      else resolve(response);
    });
  });
}

beforeAll(async () => {
  const config: AppConfig = {
    host: "127.0.0.1",
    port: 0,
    grpcHost: "127.0.0.1",
    grpcPort: 0,
    issuer: "https://auth.example.test",
    audience: ["lore.example.test"],
    publicBaseUrl: "https://auth.example.test",
    environment: "test",
    tokenTtl: 3600,
    refreshTokenTtl: 7200,
    authSessionTtl: 300,
    authSessionMaxAttempts: 5,
    authSessionLockSeconds: 60,
    loginMaxFailuresPerUserIp: 5,
    loginMaxFailuresPerIp: 100,
    loginMaxFailingIpsPerAccount: 50,
    loginLockBaseSeconds: 60,
    loginLockMaxSeconds: 900,
    loginRecentSuccessSeconds: 2592000,
    trustedProxyCount: 0,
    keyDir: join(directory, "unused-keys"),
    dbPath,
    adminUsername: "admin",
    adminPassword: "admin-password",
    allowInsecureDefaultAdminPassword: false,
    keyAlg: "RS256",
    tlsCertFile: null,
    tlsKeyFile: null,
  };
  const pair = await generateKeyPair("RS256");
  const keys: KeyMaterial = {
    publicKey: pair.publicKey,
    privateKey: pair.privateKey,
    kid: "grpc-test-key",
    alg: "RS256",
  };
  context = { config, keys, jwks: { keys: [] } };
  createUser(dbPath, "alice", "alice-password", false);
  running = await startGrpcServer(context);

  const definition = loadSync(join(import.meta.dir, "..", "proto", "auth_api.proto"), {
    keepCase: true,
    longs: Number,
    defaults: true,
    oneofs: true,
  });
  const root = loadPackageDefinition(definition) as Record<string, any>;
  const Constructor = root.epic_urc.UrcAuthApi as ServiceClientConstructor;
  authClient = new Constructor(
    `127.0.0.1:${running.port}`,
    credentials.createInsecure(),
  ) as DynamicClient;

  const rebacDefinition = loadSync(
    join(import.meta.dir, "..", "proto", "rebac_api.proto"),
    {
      keepCase: true,
      longs: Number,
      defaults: true,
      oneofs: true,
    },
  );
  const rebacRoot = loadPackageDefinition(rebacDefinition) as Record<string, any>;
  const RebacConstructor = rebacRoot.ucs.auth.RebacApi as ServiceClientConstructor;
  rebacClient = new RebacConstructor(
    `127.0.0.1:${running.port}`,
    credentials.createInsecure(),
  ) as DynamicClient;
});

afterAll(async () => {
  authClient.close();
  rebacClient.close();
  await running.close();
  closeDb(dbPath);
  rmSync(directory, { recursive: true, force: true });
});

describe("Lore gRPC authentication flow", () => {
  test("browser approval returns AuthN and repository-scoped AuthZ tokens", async () => {
    const start = await call<{
      session_code: string;
      login_url: string;
    }>(authClient, "StartAuthSession", {
      client_state: "client-state-grpc-test",
    });
    expect(start.session_code.length).toBeGreaterThan(32);
    expect(start.login_url).toContain("/login?");

    const approval = approveAuthSession(
      dbPath,
      "client-state-grpc-test",
      start.session_code,
      "alice",
      "alice-password",
      5,
      60,
    );
    expect(approval.ok).toBe(true);

    const beforePollSeconds = Math.floor(Date.now() / 1000);
    const polled = await call<{
      user_token: { user_token: string; user_id: string; expires_at: number };
    }>(authClient, "GetAuthSession", {
      client_state: "client-state-grpc-test",
      session_code: start.session_code,
    });
    const afterPollSeconds = Math.floor(Date.now() / 1000);
    expect(polled.user_token.user_id).toBe("1");
    expect(polled.user_token.expires_at).toBeGreaterThanOrEqual(
      beforePollSeconds + context.config.tokenTtl - 1,
    );
    expect(polled.user_token.expires_at).toBeLessThanOrEqual(
      afterPollSeconds + context.config.tokenTtl + 1,
    );
    const authn = polled.user_token.user_token;
    expect((await verifyToken(context.keys, context.config, authn))?.name).toBe("alice");

    const resourceId = `urc-${"b".repeat(32)}`;
    const forbiddenResourceId = `urc-${"c".repeat(32)}`;
    await call(
      rebacClient,
      "CreateResource",
      { resource_id: resourceId, resource_name: "browser-flow" },
      authn,
    );
    const permissions = await call<{
      resource_permission: Array<{ resource_id: string; permission: string[] }>;
    }>(
      authClient,
      "LookupUserPermissions",
      { resource_filter: "urc" },
      authn,
    );
    expect(permissions.resource_permission[0]?.resource_id).toBe(resourceId);

    const exchanged = await call<{
      token: { user_token: string; expires_at: number };
    }>(
      authClient,
      "ExchangeUserTokenForMultiresourceToken",
      { resource_id: [resourceId] },
      authn,
    );
    const authz = await verifyToken(
      context.keys,
      context.config,
      exchanged.token.user_token,
    );
    expect(authz?.resources).toHaveLength(1);
    expect(authz?.resources?.[0]?.resource_id).toBe(resourceId);
    // AuthZ token 的资源权限来自数据库，顺序不保证；用集合比较。
    expect([...(authz?.resources?.[0]?.permission ?? [])].sort()).toEqual([
      "admin",
      "migrate",
      "obliterate",
      "owner",
      "presign",
      "push-protected",
      "read",
      "set-protected",
      "write",
    ]);

    // 未开启 allow_partial_resources 时，只要有任意请求资源无权限即拒绝。
    await expect(
      call(
        authClient,
        "ExchangeUserTokenForMultiresourceToken",
        { resource_id: [resourceId, forbiddenResourceId], allow_partial_resources: false },
        authn,
      ),
    ).rejects.toThrow("not allowed to access every requested resource");

    // 开启 allow_partial_resources 时，仅签发用户有权限的子集。
    const partial = await call<{
      token: { user_token: string };
    }>(
      authClient,
      "ExchangeUserTokenForMultiresourceToken",
      { resource_id: [resourceId, forbiddenResourceId], allow_partial_resources: true },
      authn,
    );
    const partialAuthz = await verifyToken(
      context.keys,
      context.config,
      partial.token.user_token,
    );
    expect(partialAuthz?.resources?.map((item) => item.resource_id)).toEqual([resourceId]);

    // 即使开启 allow_partial_resources，所有资源均无权限仍应拒绝。
    await expect(
      call(
        authClient,
        "ExchangeUserTokenForMultiresourceToken",
        { resource_id: [forbiddenResourceId], allow_partial_resources: true },
        authn,
      ),
    ).rejects.toThrow("not allowed to access any requested resource");
  });
});
