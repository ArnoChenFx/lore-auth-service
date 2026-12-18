/**
 * grpc-server.ts — Lore UrcAuthApi、RebacApi 与 lore.user.v1 的原生 gRPC 实现
 *
 * Proto 文件固定复制自当前 Lore 版本。这里使用动态加载避免生成代码漂移；所有字段
 * 保持 snake_case，与 Lore Proto 一致，HTTP/2 线协议仍由 grpc-js 正常编码。
 */

import {
  Server,
  ServerCredentials,
  status,
  type GrpcObject,
  type Metadata,
  type ServiceDefinition,
  type ServiceClientConstructor,
  type ServerUnaryCall,
  type ServerWritableStream,
  type ServiceError,
  type UntypedServiceImplementation,
  type sendUnaryData,
  loadPackageDefinition,
} from "@grpc/grpc-js";
import { loadSync } from "@grpc/proto-loader";
import { readFileSync } from "fs";
import { fileURLToPath } from "url";

// 使用 Bun 的文件导入属性把 Proto 固化进独立可执行程序。开发模式下它们仍指向仓库
// 中的源文件；Bun Compile 会把路径改写为 $bunfs 内部路径，proto-loader 可照常读取。
import authProtoPath from "../proto/auth_api.proto" with { type: "file" };
import rebacProtoPath from "../proto/rebac_api.proto" with { type: "file" };
import userProtoPath from "../proto/user.proto" with { type: "file" };

import { isStandaloneExecutable } from "./build-environment";
import type { AuthServiceContext } from "./context";
import {
  createAuthSession,
  createResource,
  deleteResource,
  ensureResource,
  getApprovedSessionUser,
  getResource,
  getUserById,
  getUserByUsername,
  getUserResourcePermissions,
  hasResourcePermission,
  renameResource,
  type AuthResource,
  type ResourcePermission,
  type User,
} from "./db";
import {
  extractBearerToken,
  issueAuthenticationToken,
  issueAuthorizationToken,
  verifyToken,
} from "./jwt";

type UnaryCall<Request = Record<string, unknown>> = ServerUnaryCall<
  Request,
  Record<string, unknown>
>;
type WritableCall<Request = Record<string, unknown>> = ServerWritableStream<
  Request,
  Record<string, unknown>
>;
type UnaryCallback<Response = Record<string, unknown>> = sendUnaryData<Response>;

interface AuthApiPackage extends GrpcObject {
  UrcAuthApi: ServiceClientConstructor;
}

interface RebacApiPackage extends GrpcObject {
  RebacApi: ServiceClientConstructor;
}

interface LoreUserV1Package extends GrpcObject {
  UserService: ServiceClientConstructor;
  RepositoryRegistryService: ServiceClientConstructor;
}

interface LoadedLoreProto {
  authService: ServiceDefinition;
  rebacService: ServiceDefinition;
  userService: ServiceDefinition;
  repositoryRegistryService: ServiceDefinition;
}

export interface RunningGrpcServer {
  server: Server;
  port: number;
  secure: boolean;
  close(): Promise<void>;
}

/**
 * 普通 Bun 环境直接读取仓库中的 Proto，便于开发和测试时观察源文件变更；
 * Bun Compile 产物则只使用 `with { type: "file" }` 生成的 `$bunfs` 内嵌路径。
 */
function loreProtoPaths(): [string, string, string] {
  if (isStandaloneExecutable) {
    if (Bun.embeddedFiles.length < 3) {
      throw new Error("Standalone executable does not contain all embedded Proto files");
    }
    return [authProtoPath, rebacProtoPath, userProtoPath];
  }

  return [
    fileURLToPath(new URL("../proto/auth_api.proto", import.meta.url)),
    fileURLToPath(new URL("../proto/rebac_api.proto", import.meta.url)),
    fileURLToPath(new URL("../proto/user.proto", import.meta.url)),
  ];
}

export function loadLoreProto(): LoadedLoreProto {
  const definition = loadSync(loreProtoPaths(), {
    keepCase: true,
    longs: Number,
    enums: String,
    defaults: true,
    oneofs: true,
  });
  const root = loadPackageDefinition(definition) as GrpcObject;
  const epicUrc = root.epic_urc as AuthApiPackage | undefined;
  const ucs = root.ucs as GrpcObject | undefined;
  const ucsAuth = ucs?.auth as RebacApiPackage | undefined;
  const lore = root.lore as GrpcObject | undefined;
  const loreUser = lore?.user as GrpcObject | undefined;
  const loreUserV1 = loreUser?.v1 as LoreUserV1Package | undefined;
  if (
    !epicUrc?.UrcAuthApi?.service ||
    !ucsAuth?.RebacApi?.service ||
    !loreUserV1?.UserService?.service ||
    !loreUserV1?.RepositoryRegistryService?.service
  ) {
    throw new Error("Lore authentication Proto services could not be loaded");
  }
  return {
    authService: epicUrc.UrcAuthApi.service,
    rebacService: ucsAuth.RebacApi.service,
    userService: loreUserV1.UserService.service,
    repositoryRegistryService: loreUserV1.RepositoryRegistryService.service,
  };
}

function grpcError(code: status, message: string): ServiceError {
  return Object.assign(new Error(message), { code }) as ServiceError;
}

function metadataBearer(metadata: Metadata): string | null {
  const value = metadata.get("authorization")[0];
  const raw = Buffer.isBuffer(value) ? value.toString("utf8") : value;
  return extractBearerToken(typeof raw === "string" ? raw : null);
}

async function userFromToken(
  context: AuthServiceContext,
  token: string | null,
): Promise<User | null> {
  if (!token) return null;
  const payload = await verifyToken(context.keys, context.config, token);
  if (!payload || !/^\d+$/.test(payload.sub)) return null;
  return getUserById(context.config.dbPath, Number(payload.sub));
}

async function requireCallerFromMetadata(
  context: AuthServiceContext,
  metadata: Metadata,
): Promise<User> {
  const user = await userFromToken(context, metadataBearer(metadata));
  if (!user) throw grpcError(status.UNAUTHENTICATED, "Valid Authorization Bearer token required");
  return user;
}

async function requireCaller(
  context: AuthServiceContext,
  call: UnaryCall,
): Promise<User> {
  return requireCallerFromMetadata(context, call.metadata);
}

function asUserToken(
  token: string,
  user: User,
  expiresAtSeconds: number,
): Record<string, unknown> {
  return {
    user_token: token,
    expires_at: expiresAtSeconds,
    user_id: String(user.id),
    user_name: user.username,
  };
}

/**
 * `UrcAuthApi` 的 `UserToken.expires_at` 约定为秒级 Unix 时间戳；上游 Lore 客户端的
 * `seconds_to_ms` 会将其乘以 1000 转为毫秒。
 */
function tokenExpirySeconds(context: AuthServiceContext): number {
  return Math.floor(Date.now() / 1000) + context.config.tokenTtl;
}

function validClientState(value: unknown): value is string {
  return typeof value === "string" && value.length >= 8 && value.length <= 512;
}

function validSessionCode(value: unknown): value is string {
  return typeof value === "string" && value.length >= 32 && value.length <= 512;
}

function validResourceId(resourceId: string): boolean {
  return /^urc-[0-9a-fA-F]{32}$/.test(resourceId);
}

function repositoryBytesToResourceId(bytes: unknown): string | null {
  if (!bytes || !(bytes instanceof Uint8Array || Buffer.isBuffer(bytes))) return null;
  const buffer = Buffer.from(bytes);
  if (buffer.length !== 16) return null;
  if (buffer.every((byte) => byte === 0)) return null;
  return `urc-${buffer.toString("hex").toLowerCase()}`;
}

function optionalPartitionToResourceId(bytes: unknown): { valid: boolean; resourceId: string | null } {
  if (bytes === undefined || bytes === null) return { valid: true, resourceId: null };
  if (!(bytes instanceof Uint8Array || Buffer.isBuffer(bytes))) {
    return { valid: false, resourceId: null };
  }
  const buffer = Buffer.from(bytes);
  if (buffer.length === 0) return { valid: true, resourceId: null };
  if (buffer.length !== 16) return { valid: false, resourceId: null };
  if (buffer.every((byte) => byte === 0)) return { valid: true, resourceId: null };
  return { valid: true, resourceId: `urc-${buffer.toString("hex").toLowerCase()}` };
}

function canAdministerResource(
  dbPath: string,
  caller: User,
  resource: AuthResource,
): boolean {
  if (caller.is_admin === 1) return true;
  if (
    hasResourcePermission(dbPath, caller, resource.resource_id, "admin") ||
    hasResourcePermission(dbPath, caller, resource.resource_id, "owner")
  ) {
    return true;
  }
  return (
    resource.created_by_user_id === caller.id &&
    hasResourcePermission(dbPath, caller, resource.resource_id, "write")
  );
}

function asLoreUserV1(user: User): Record<string, unknown> {
  return {
    id: String(user.id),
    display_name: user.username,
    username: user.username,
  };
}

function unary<Request, Response>(
  handler: (call: UnaryCall<Request>) => Promise<Response> | Response,
): (call: UnaryCall<Request>, callback: UnaryCallback<Response>) => void {
  return (call, callback) => {
    Promise.resolve(handler(call)).then(
      (response) => callback(null, response),
      (error: unknown) => {
        callback(
          error && typeof error === "object" && "code" in error
            ? (error as ServiceError)
            : grpcError(status.INTERNAL, "Authentication service operation failed"),
          null,
        );
      },
    );
  };
}

function serverStreaming<Request>(
  handler: (call: WritableCall<Request>) => Promise<void> | void,
): (call: WritableCall<Request>) => void {
  return (call) => {
    Promise.resolve(handler(call)).catch((error: unknown) => {
      const serviceError =
        error && typeof error === "object" && "code" in error
          ? (error as ServiceError)
          : grpcError(status.INTERNAL, "Authentication service operation failed");
      call.emit("error", serviceError);
    });
  };
}

async function resolveTargetUser(
  context: AuthServiceContext,
  caller: User,
  targetUser: { user_token?: string } | undefined,
): Promise<User> {
  if (!targetUser?.user_token) return caller;
  const target = await userFromToken(context, targetUser.user_token);
  if (!target) throw grpcError(status.UNAUTHENTICATED, "Target user token is invalid");
  if (target.id !== caller.id && caller.is_admin !== 1) {
    throw grpcError(status.PERMISSION_DENIED, "Target user lookup requires administrator access");
  }
  return target;
}

function buildAuthImplementation(
  context: AuthServiceContext,
): UntypedServiceImplementation {
  return {
    HealthCheck: unary(() => ({ status: "ok" })),

    StartAuthSession: unary<{ client_state?: string }, Record<string, unknown>>((call) => {
      const clientState = call.request.client_state;
      if (!validClientState(clientState)) {
        throw grpcError(status.INVALID_ARGUMENT, "client_state is required");
      }
      const session = createAuthSession(
        context.config.dbPath,
        clientState,
        context.config.authSessionTtl,
      );
      const url = new URL("/login", `${context.config.publicBaseUrl}/`);
      url.searchParams.set("session_code", session.sessionCode);
      url.searchParams.set("client_state", clientState);
      return {
        session_code: session.sessionCode,
        login_url: url.toString(),
      };
    }),

    GetAuthSession: unary<
      { client_state?: string; session_code?: string },
      Record<string, unknown>
    >(async (call) => {
      const { client_state: clientState, session_code: sessionCode } = call.request;
      if (!validClientState(clientState) || !validSessionCode(sessionCode)) {
        throw grpcError(status.INVALID_ARGUMENT, "client_state and session_code are required");
      }
      const user = getApprovedSessionUser(context.config.dbPath, clientState, sessionCode);
      if (!user) return {};
      const token = await issueAuthenticationToken(context.keys, context.config, user);
      return {
        user_token: asUserToken(token, user, tokenExpirySeconds(context)),
      };
    }),

    RefreshAuthSession: unary(() => {
      throw grpcError(
        status.UNIMPLEMENTED,
        "Lore's current UcsAuthentication client does not send a refresh token",
      );
    }),

    VerifyUser: unary<
      { target_user?: { user_token?: string } },
      Record<string, unknown>
    >(async (call) => {
      const token = call.request.target_user?.user_token;
      const user = await userFromToken(context, token ?? null);
      if (!user) throw grpcError(status.UNAUTHENTICATED, "User token is invalid");
      return {
        user_info: { user_id: String(user.id), display_name: user.username },
      };
    }),

    ExchangeExternalTokenForUserToken: unary<
      { external_token?: string },
      Record<string, unknown>
    >(async (call) => {
      const user = await userFromToken(context, call.request.external_token ?? null);
      if (!user) throw grpcError(status.UNAUTHENTICATED, "External token is invalid");
      const token = await issueAuthenticationToken(context.keys, context.config, user);
      return {
        user_token: asUserToken(token, user, tokenExpirySeconds(context)),
      };
    }),

    ExchangeAPIKeyForUserToken: unary(() => {
      throw grpcError(status.UNIMPLEMENTED, "API key authentication is not configured");
    }),

    ExchangeUserTokenForMultiresourceToken: unary<
      { resource_id?: string[]; allow_partial_resources?: boolean },
      Record<string, unknown>
    >(async (call) => {
      const user = await requireCaller(context, call);
      const requested = [...new Set(call.request.resource_id ?? [])];
      if (requested.length === 0 || requested.some((item) => !validResourceId(item))) {
        throw grpcError(status.INVALID_ARGUMENT, "At least one valid urc-<repository-id> is required");
      }

      if (user.is_admin === 1) {
        // 管理员首次访问旧仓库时自动登记资源，便于从启用 Auth 前的部署平滑迁移。
        for (const resourceId of requested) {
          ensureResource(context.config.dbPath, resourceId);
        }
      }
      const available = new Map(
        getUserResourcePermissions(context.config.dbPath, user).map((item) => [
          item.resource_id,
          item,
        ]),
      );
      const resources = requested
        .map((resourceId) => available.get(resourceId))
        .filter((item): item is ResourcePermission => Boolean(item));
      const allowPartial = call.request.allow_partial_resources === true;
      if (allowPartial ? resources.length === 0 : resources.length !== requested.length) {
        throw grpcError(
          status.PERMISSION_DENIED,
          allowPartial
            ? "User is not allowed to access any requested resource"
            : "User is not allowed to access every requested resource",
        );
      }

      const token = await issueAuthorizationToken(
        context.keys,
        context.config,
        user,
        resources,
      );
      return {
        token: asUserToken(token, user, tokenExpirySeconds(context)),
      };
    }),

    CheckUserPermission: unary<
      { resource_id?: string[]; target_user?: { user_token?: string } },
      Record<string, unknown>
    >(async (call) => {
      const caller = await requireCaller(context, call);
      const target = await resolveTargetUser(context, caller, call.request.target_user);
      const requested = [...new Set(call.request.resource_id ?? [])];
      const permissions = new Map(
        getUserResourcePermissions(context.config.dbPath, target).map((item) => [
          item.resource_id,
          item,
        ]),
      );
      const allowed: ResourcePermission[] = [];
      const denied: ResourcePermission[] = [];
      for (const resourceId of requested) {
        const permission = permissions.get(resourceId);
        if (permission) {
          allowed.push(permission);
        } else {
          denied.push({ resource_id: resourceId, permission: [] });
        }
      }
      return {
        allowed_resource_permission: allowed,
        denied_resource_permission: denied,
      };
    }),

    LookupUserPermissions: unary<
      { resource_filter?: string; page_size?: number; page_token?: string },
      Record<string, unknown>
    >(async (call) => {
      const user = await requireCaller(context, call);
      const all = getUserResourcePermissions(
        context.config.dbPath,
        user,
        call.request.resource_filter ?? "",
      );
      const pageSize = Math.min(Math.max(call.request.page_size || 1000, 1), 5000);
      const rawOffset = call.request.page_token ?? "";
      if (rawOffset && !/^\d+$/.test(rawOffset)) {
        throw grpcError(status.INVALID_ARGUMENT, "page_token is invalid");
      }
      const offset = rawOffset ? Number(rawOffset) : 0;
      if (!Number.isSafeInteger(offset) || offset < 0) {
        throw grpcError(status.INVALID_ARGUMENT, "page_token is invalid");
      }
      const nextOffset = offset + pageSize;
      return {
        resource_permission: all.slice(offset, nextOffset),
        next_page_token: all.length > nextOffset ? String(nextOffset) : "",
      };
    }),

    GetUserInfo: unary<
      { resource_id?: string; user_id?: string[] },
      Record<string, unknown>
    >(async (call) => {
      const caller = await requireCaller(context, call);
      const resourceId = call.request.resource_id ?? "";
      if (!resourceId || !hasResourcePermission(context.config.dbPath, caller, resourceId)) {
        throw grpcError(status.PERMISSION_DENIED, "Repository access is required");
      }
      const userInfo = (call.request.user_id ?? [])
        .map((id) => (/^\d+$/.test(id) ? getUserById(context.config.dbPath, Number(id)) : null))
        .filter((user): user is User => Boolean(user))
        .map((user) => ({ user_id: String(user.id), display_name: user.username }));
      return { user_info: userInfo };
    }),

    GetUserId: unary<
      { resource_id?: string; user_display_name?: string },
      Record<string, unknown>
    >(async (call) => {
      const caller = await requireCaller(context, call);
      const resourceId = call.request.resource_id ?? "";
      if (!resourceId || !hasResourcePermission(context.config.dbPath, caller, resourceId)) {
        throw grpcError(status.PERMISSION_DENIED, "Repository access is required");
      }
      const user = getUserByUsername(
        context.config.dbPath,
        call.request.user_display_name ?? "",
      );
      return {
        user_info: user
          ? { user_id: String(user.id), display_name: user.username }
          : undefined,
      };
    }),

    GetProviderUserId: unary<{ user_id?: string }, Record<string, unknown>>(async (call) => {
      await requireCaller(context, call);
      const userId = call.request.user_id ?? "";
      if (!/^\d+$/.test(userId) || !getUserById(context.config.dbPath, Number(userId))) {
        throw grpcError(status.NOT_FOUND, "User was not found");
      }
      return { user_id: userId, provider_user_id: userId };
    }),
  };
}

function buildRebacImplementation(
  context: AuthServiceContext,
): UntypedServiceImplementation {
  return {
    CreateResource: unary<
      { resource_id?: string; resource_name?: string },
      Record<string, never>
    >(async (call) => {
      const caller = await requireCaller(context, call);
      const resourceId = call.request.resource_id ?? "";
      if (!validResourceId(resourceId)) {
        throw grpcError(status.INVALID_ARGUMENT, "resource_id must be urc-<repository-id>");
      }
      const created = createResource(
        context.config.dbPath,
        resourceId,
        call.request.resource_name ?? resourceId,
        caller.id,
      );
      if (!created) throw grpcError(status.ALREADY_EXISTS, "Resource already exists");
      return {};
    }),

    DeleteResource: unary<{ resource_id?: string }, Record<string, never>>(async (call) => {
      const caller = await requireCaller(context, call);
      const resourceId = call.request.resource_id ?? "";
      const existing = validResourceId(resourceId)
        ? getResource(context.config.dbPath, resourceId)
        : null;
      if (!existing) {
        throw grpcError(status.NOT_FOUND, "Resource was not found");
      }
      if (!canAdministerResource(context.config.dbPath, caller, existing)) {
        throw grpcError(status.PERMISSION_DENIED, "Resource administrator access is required");
      }
      deleteResource(context.config.dbPath, resourceId);
      return {};
    }),
  };
}

function buildUserServiceImplementation(
  context: AuthServiceContext,
): UntypedServiceImplementation {
  return {
    UserGet: unary<
      { partition?: Uint8Array; id?: string[] },
      Record<string, unknown>
    >(async (call) => {
      const caller = await requireCaller(context, call);
      const partition = optionalPartitionToResourceId(call.request.partition);
      if (!partition.valid) {
        throw grpcError(status.INVALID_ARGUMENT, "partition must be empty or a 16-byte repository ID");
      }
      if (
        partition.resourceId &&
        !hasResourcePermission(context.config.dbPath, caller, partition.resourceId)
      ) {
        throw grpcError(status.PERMISSION_DENIED, "Repository access is required");
      }
      const uniqueIds = [...new Set(call.request.id ?? [])];
      const users = uniqueIds
        .map((id) => (/^\d+$/.test(id) ? getUserById(context.config.dbPath, Number(id)) : null))
        .filter((user): user is User => Boolean(user))
        .map(asLoreUserV1);
      return { user: users };
    }),

    UserFind: unary<
      { partition?: Uint8Array; query?: string; username?: string; display_name?: string },
      Record<string, unknown>
    >(async (call) => {
      const caller = await requireCaller(context, call);
      const partition = optionalPartitionToResourceId(call.request.partition);
      if (!partition.valid) {
        throw grpcError(status.INVALID_ARGUMENT, "partition must be empty or a 16-byte repository ID");
      }
      if (
        partition.resourceId &&
        !hasResourcePermission(context.config.dbPath, caller, partition.resourceId)
      ) {
        throw grpcError(status.PERMISSION_DENIED, "Repository access is required");
      }
      const candidate =
        call.request.query === "username"
          ? (call.request.username ?? "")
          : call.request.query === "display_name"
            ? (call.request.display_name ?? "")
            : (call.request.username || call.request.display_name || "");
      const trimmed = candidate.trim();
      if (!trimmed) return { user: [] };
      const user = getUserByUsername(context.config.dbPath, trimmed);
      return { user: user ? [asLoreUserV1(user)] : [] };
    }),
  };
}

function buildRepositoryRegistryImplementation(
  context: AuthServiceContext,
): UntypedServiceImplementation {
  return {
    RepositoryList: serverStreaming<Record<string, never>>(async (call) => {
      const caller = await requireCallerFromMetadata(context, call.metadata);
      const entries = getUserResourcePermissions(context.config.dbPath, caller, "urc-");
      for (const entry of entries) {
        if (!validResourceId(entry.resource_id)) continue;
        call.write({
          id: Buffer.from(entry.resource_id.slice(4), "hex"),
          permission: entry.permission,
        });
      }
      call.end();
    }),

    RepositoryRegister: unary<
      { id?: Uint8Array; name?: string },
      Record<string, never>
    >(async (call) => {
      const caller = await requireCaller(context, call);
      const resourceId = repositoryBytesToResourceId(call.request.id);
      if (!resourceId) {
        throw grpcError(status.INVALID_ARGUMENT, "id must be a non-zero 16-byte repository ID");
      }
      const name = (call.request.name ?? "").trim();
      if (!name) {
        throw grpcError(status.INVALID_ARGUMENT, "name is required");
      }
      const existing = getResource(context.config.dbPath, resourceId);
      if (existing) {
        if (existing.resource_name !== name) {
          throw grpcError(
            status.ALREADY_EXISTS,
            "Repository is already registered under another name",
          );
        }
        if (
          !canAdministerResource(context.config.dbPath, caller, existing) &&
          !hasResourcePermission(context.config.dbPath, caller, resourceId, "write")
        ) {
          throw grpcError(status.PERMISSION_DENIED, "Not permitted to register this repository");
        }
        return {};
      }
      createResource(context.config.dbPath, resourceId, name, caller.id);
      return {};
    }),

    RepositoryUnregister: unary<
      { id?: Uint8Array },
      Record<string, never>
    >(async (call) => {
      const caller = await requireCaller(context, call);
      const resourceId = repositoryBytesToResourceId(call.request.id);
      if (!resourceId) {
        throw grpcError(status.INVALID_ARGUMENT, "id must be a non-zero 16-byte repository ID");
      }
      const existing = getResource(context.config.dbPath, resourceId);
      // 遵循 lore.user.v1 契约：注销未登记的仓库按幂等成功处理。
      if (!existing) return {};
      if (!canAdministerResource(context.config.dbPath, caller, existing)) {
        throw grpcError(status.PERMISSION_DENIED, "Not permitted to delete this repository");
      }
      deleteResource(context.config.dbPath, resourceId);
      return {};
    }),

    RepositoryRename: unary<
      { id?: Uint8Array; name?: string },
      Record<string, never>
    >(async (call) => {
      const caller = await requireCaller(context, call);
      const resourceId = repositoryBytesToResourceId(call.request.id);
      if (!resourceId) {
        throw grpcError(status.INVALID_ARGUMENT, "id must be a non-zero 16-byte repository ID");
      }
      const name = (call.request.name ?? "").trim();
      if (!name) {
        throw grpcError(status.INVALID_ARGUMENT, "name is required");
      }
      const existing = getResource(context.config.dbPath, resourceId);
      if (!existing) {
        throw grpcError(status.NOT_FOUND, "Repository was not found");
      }
      if (!canAdministerResource(context.config.dbPath, caller, existing)) {
        throw grpcError(status.PERMISSION_DENIED, "Not permitted to rename this repository");
      }
      if (existing.resource_name === name) return {};
      renameResource(context.config.dbPath, resourceId, name);
      return {};
    }),
  };
}

function serverCredentials(context: AuthServiceContext): {
  credentials: ServerCredentials;
  secure: boolean;
} {
  const { tlsCertFile, tlsKeyFile } = context.config;
  if ((tlsCertFile && !tlsKeyFile) || (!tlsCertFile && tlsKeyFile)) {
    throw new Error("TLS_CERT_FILE and TLS_KEY_FILE must be configured together");
  }
  if (!tlsCertFile || !tlsKeyFile) {
    return { credentials: ServerCredentials.createInsecure(), secure: false };
  }
  return {
    credentials: ServerCredentials.createSsl(
      null,
      [
        {
          private_key: readFileSync(tlsKeyFile),
          cert_chain: readFileSync(tlsCertFile),
        },
      ],
      false,
    ),
    secure: true,
  };
}

export async function startGrpcServer(
  context: AuthServiceContext,
): Promise<RunningGrpcServer> {
  const proto = loadLoreProto();
  const server = new Server({
    "grpc.max_receive_message_length": 1024 * 1024,
    "grpc.max_send_message_length": 1024 * 1024,
  });
  server.addService(proto.authService, buildAuthImplementation(context));
  server.addService(proto.rebacService, buildRebacImplementation(context));
  server.addService(proto.userService, buildUserServiceImplementation(context));
  server.addService(
    proto.repositoryRegistryService,
    buildRepositoryRegistryImplementation(context),
  );

  const { credentials, secure } = serverCredentials(context);
  const address = `${context.config.grpcHost}:${context.config.grpcPort}`;
  const port = await new Promise<number>((resolve, reject) => {
    server.bindAsync(address, credentials, (error, boundPort) => {
      if (error) reject(error);
      else resolve(boundPort);
    });
  });

  return {
    server,
    port,
    secure,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.tryShutdown((error) => {
          if (error) reject(error);
          else resolve();
        });
      }),
  };
}
