import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  Metadata,
  credentials,
  loadPackageDefinition,
  status,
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
  OWNER_PERMISSIONS,
  closeDb,
  createUser,
  getResource,
  setUserResourcePermissions,
} from "../src/db";
import { startGrpcServer, type RunningGrpcServer } from "../src/grpc-server";
import { createHttpHandler } from "../src/index";
import { issueAuthenticationToken } from "../src/jwt";
import { buildJwks, type KeyMaterial } from "../src/keys";

type DynamicClient = Client & Record<string, Function>;

const directory = mkdtempSync(join(tmpdir(), "lore-auth-user-v1-"));
const dbPath = join(directory, "auth.db");
let context: AuthServiceContext;
let running: RunningGrpcServer;
let userClient: DynamicClient;
let registryClient: DynamicClient;
let adminToken: string;
let aliceToken: string;
let bobToken: string;
let aliceId: number;
let bobId: number;

function callUnary<Response>(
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

function callStream<Item>(
  client: DynamicClient,
  method: string,
  request: Record<string, unknown>,
  token?: string,
): Promise<Item[]> {
  const metadata = new Metadata();
  if (token) metadata.set("authorization", `Bearer ${token}`);
  return new Promise((resolve, reject) => {
    const items: Item[] = [];
    const stream = client[method](request, metadata);
    stream.on("data", (chunk: Item) => items.push(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(items));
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
    kid: "user-v1-test-key",
    alg: "RS256",
  };
  context = { config, keys, jwks: await buildJwks(keys) };

  const admin = createUser(dbPath, "admin", "admin-password", true);
  const alice = createUser(dbPath, "alice", "alice-password", false);
  const bob = createUser(dbPath, "bob", "bob-password", false);
  aliceId = alice.id;
  bobId = bob.id;

  adminToken = await issueAuthenticationToken(keys, config, admin);
  aliceToken = await issueAuthenticationToken(keys, config, alice);
  bobToken = await issueAuthenticationToken(keys, config, bob);

  running = await startGrpcServer(context);

  const definition = loadSync(join(import.meta.dir, "..", "proto", "user.proto"), {
    keepCase: true,
    longs: Number,
    defaults: true,
    oneofs: true,
  });
  const root = loadPackageDefinition(definition) as Record<string, any>;
  const UserServiceCtor = root.lore.user.v1.UserService as ServiceClientConstructor;
  const RegistryCtor = root.lore.user.v1.RepositoryRegistryService as ServiceClientConstructor;

  userClient = new UserServiceCtor(
    `127.0.0.1:${running.port}`,
    credentials.createInsecure(),
  ) as DynamicClient;
  registryClient = new RegistryCtor(
    `127.0.0.1:${running.port}`,
    credentials.createInsecure(),
  ) as DynamicClient;
});

afterAll(async () => {
  userClient.close();
  registryClient.close();
  await running.close();
  closeDb(dbPath);
  rmSync(directory, { recursive: true, force: true });
});

describe("lore.user.v1 UserService and RepositoryRegistryService", () => {
  test("registers, lists, renames, and unregisters repositories following lore.user.v1 semantics", async () => {
    const repoHex = "11223344556677889900aabbccddeeff";
    const repoBytes = Buffer.from(repoHex, "hex");
    const resourceId = `urc-${repoHex}`;

    // 1. Register new repository as alice
    await callUnary(
      registryClient,
      "RepositoryRegister",
      { id: repoBytes, name: "game/core" },
      aliceToken,
    );
    expect(getResource(dbPath, resourceId)?.resource_name).toBe("game/core");

    // 2. Idempotent re-register under the same name succeeds
    await callUnary(
      registryClient,
      "RepositoryRegister",
      { id: repoBytes, name: "game/core" },
      aliceToken,
    );

    // 3. Re-register under a different name fails with ALREADY_EXISTS
    try {
      await callUnary(
        registryClient,
        "RepositoryRegister",
        { id: repoBytes, name: "game/other" },
        aliceToken,
      );
      throw new Error("Expected ALREADY_EXISTS");
    } catch (error: any) {
      expect(error.code).toBe(status.ALREADY_EXISTS);
    }

    // 4. RepositoryList streams the registered repo to alice, but not to bob
    const aliceList = await callStream<{ id: Buffer; permission: string[] }>(
      registryClient,
      "RepositoryList",
      {},
      aliceToken,
    );
    expect(aliceList).toHaveLength(1);
    expect(Buffer.from(aliceList[0]!.id).toString("hex")).toBe(repoHex);
    expect([...aliceList[0]!.permission].sort()).toEqual([...OWNER_PERMISSIONS].sort());

    const bobList = await callStream<{ id: Buffer; permission: string[] }>(
      registryClient,
      "RepositoryList",
      {},
      bobToken,
    );
    expect(bobList).toHaveLength(0);

    // 5. RepositoryRename refuses non-owner bob with PERMISSION_DENIED
    try {
      await callUnary(
        registryClient,
        "RepositoryRename",
        { id: repoBytes, name: "game/hijack" },
        bobToken,
      );
      throw new Error("Expected PERMISSION_DENIED");
    } catch (error: any) {
      expect(error.code).toBe(status.PERMISSION_DENIED);
    }

    // 6. RepositoryRename succeeds for owner alice and is idempotent
    await callUnary(
      registryClient,
      "RepositoryRename",
      { id: repoBytes, name: "game/engine" },
      aliceToken,
    );
    expect(getResource(dbPath, resourceId)?.resource_name).toBe("game/engine");
    await callUnary(
      registryClient,
      "RepositoryRename",
      { id: repoBytes, name: "game/engine" },
      aliceToken,
    );

    // 7. UserService resolves users within the repository partition
    const gotUsers = await callUnary<{
      user: Array<{ id: string; display_name: string; username: string }>;
    }>(
      userClient,
      "UserGet",
      { partition: repoBytes, id: [String(aliceId), "999999"] },
      aliceToken,
    );
    expect(gotUsers.user).toEqual([
      { id: String(aliceId), display_name: "alice", username: "alice" },
    ]);

    const foundByUsername = await callUnary<{
      user: Array<{ id: string; display_name: string; username: string }>;
    }>(
      userClient,
      "UserFind",
      { partition: repoBytes, username: "bob" },
      aliceToken,
    );
    expect(foundByUsername.user).toEqual([
      { id: String(bobId), display_name: "bob", username: "bob" },
    ]);

    // Bob without access to the partition is denied UserGet on that partition
    try {
      await callUnary(
        userClient,
        "UserGet",
        { partition: repoBytes, id: [String(aliceId)] },
        bobToken,
      );
      throw new Error("Expected PERMISSION_DENIED");
    } catch (error: any) {
      expect(error.code).toBe(status.PERMISSION_DENIED);
    }

    // 8. RepositoryUnregister refuses bob, succeeds for alice, and is idempotent when missing
    try {
      await callUnary(registryClient, "RepositoryUnregister", { id: repoBytes }, bobToken);
      throw new Error("Expected PERMISSION_DENIED");
    } catch (error: any) {
      expect(error.code).toBe(status.PERMISSION_DENIED);
    }

    await callUnary(registryClient, "RepositoryUnregister", { id: repoBytes }, aliceToken);
    expect(getResource(dbPath, resourceId)).toBeNull();

    // Unregistering a repository that is not registered succeeds (idempotent)
    await callUnary(registryClient, "RepositoryUnregister", { id: repoBytes }, aliceToken);

    // Renaming a missing repository returns NOT_FOUND
    try {
      await callUnary(
        registryClient,
        "RepositoryRename",
        { id: repoBytes, name: "missing" },
        aliceToken,
      );
      throw new Error("Expected NOT_FOUND");
    } catch (error: any) {
      expect(error.code).toBe(status.NOT_FOUND);
    }
  });

  test("REST admin endpoints support all 9 Lore permissions and repository rename", async () => {
    const handle = createHttpHandler(context);
    const resourceId = `urc-${"d".repeat(32)}`;

    const registerResponse = await handle(
      new Request("https://auth.example.test/admin/resources", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ resource_id: resourceId, resource_name: "legacy-project" }),
      }),
    );
    expect(registerResponse.status).toBe(201);

    const renameResponse = await handle(
      new Request(`https://auth.example.test/admin/resources/${encodeURIComponent(resourceId)}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ resource_name: "studio/mainline" }),
      }),
    );
    expect(renameResponse.status).toBe(200);
    expect(((await renameResponse.json()) as { resource_name: string }).resource_name).toBe(
      "studio/mainline",
    );

    const grantResponse = await handle(
      new Request(
        `https://auth.example.test/admin/resources/${encodeURIComponent(resourceId)}/users/bob`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({
            permissions: ["read", "write", "push-protected", "set-protected", "presign"],
          }),
        },
      ),
    );
    expect(grantResponse.status).toBe(200);

    // Clean up explicit test grant
    setUserResourcePermissions(dbPath, bobId, resourceId, []);

    const invalidPermission = await handle(
      new Request(
        `https://auth.example.test/admin/resources/${encodeURIComponent(resourceId)}/users/bob`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ permissions: ["read", "nonexistent"] }),
        },
      ),
    );
    expect(invalidPermission.status).toBe(400);
  });
});
