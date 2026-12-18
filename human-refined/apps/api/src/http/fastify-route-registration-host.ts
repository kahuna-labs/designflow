import type {
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
} from "fastify";
import fastifyCookie from "@fastify/cookie";
import fastifyMultipart from "@fastify/multipart";
import { ZodError } from "zod";

import { FastifySessionAuthenticationGuard } from "../auth/fastify-session-authentication-guard.js";
import { FastifySessionCookieAdapter } from "../auth/fastify-session-cookie-adapter.js";
import { FastifyApiRouteHandlers } from "./fastify-api-route-handlers.js";
import { FastifyCsrfOriginGuard } from "./fastify-csrf-origin-guard.js";
import { FastifyErrorResponseMapper } from "./fastify-error-response-mapper.js";
import { ReadinessEndpoint } from "./readiness-endpoint.js";

function isUnsafeHttpMethod(method: string): boolean {
  return !["GET", "HEAD", "OPTIONS", "TRACE"].includes(method);
}

function requestPath(request: FastifyRequest): string {
  return request.url.split("?", 1)[0];
}

function isPublicAuthenticationMutation(request: FastifyRequest): boolean {
  const path = requestPath(request);

  return (
    request.method === "POST" &&
    (path === "/api/accounts" || path === "/api/auth/sign-in")
  );
}

export class FastifyRouteRegistrationHost {
  private registrationFrozen = false;

  public constructor(private readonly app: FastifyInstance) {}

  public register_fastify_participants(
    api_route_handlers: FastifyApiRouteHandlers,
    readiness_endpoint: ReadinessEndpoint,
    session_authentication_guard: FastifySessionAuthenticationGuard,
    csrf_origin_guard: FastifyCsrfOriginGuard,
    session_cookie_adapter: FastifySessionCookieAdapter,
    error_response_mapper: FastifyErrorResponseMapper,
  ): void {
    if (this.registrationFrozen) {
      throw new Error("Fastify participant registration is already frozen.");
    }

    if (this.app.server.listening) {
      throw new Error(
        "Fastify participants cannot be registered after the server starts listening.",
      );
    }

    if (
      !(api_route_handlers instanceof FastifyApiRouteHandlers) ||
      !(readiness_endpoint instanceof ReadinessEndpoint) ||
      !(session_authentication_guard instanceof FastifySessionAuthenticationGuard) ||
      !(csrf_origin_guard instanceof FastifyCsrfOriginGuard) ||
      !(session_cookie_adapter instanceof FastifySessionCookieAdapter) ||
      !(error_response_mapper instanceof FastifyErrorResponseMapper)
    ) {
      throw new Error("Fastify participant registration is incomplete or invalid.");
    }

    const participants = new Set<unknown>([
      api_route_handlers,
      readiness_endpoint,
      session_authentication_guard,
      csrf_origin_guard,
      session_cookie_adapter,
      error_response_mapper,
    ]);

    if (participants.size !== 6) {
      throw new Error("Fastify participant registration contains duplicates.");
    }

    // Multipart route handlers depend on request.file(); Fastify Multipart uses
    // the app's configured body limit unless a route supplies a file limit.
    this.app.register(fastifyMultipart);
    this.app.register(fastifyCookie);

    //  Zod boundary failures use mapError; operational failures use the mapper's persistence-aware path.
    this.app.setErrorHandler((error, request, reply) => {
      const mapped =
        error instanceof ZodError
          ? error_response_mapper.mapError(error, request.id)
          : error_response_mapper.mapOperationError(error, request.id);

      return reply
        .code(mapped.statusCode)
        .type(mapped.contentType)
        .send(mapped.body);
    });

    const csrfAdmission = async (
      request: FastifyRequest,
      reply: FastifyReply,
    ): Promise<void> => {
      if (isUnsafeHttpMethod(request.method)) {
        csrf_origin_guard.validateUnsafeRequestOrigin(request, reply);
      }
    };

    const sessionAdmission = async (
      request: FastifyRequest,
      reply: FastifyReply,
    ): Promise<void> => {
      if (isPublicAuthenticationMutation(request)) {
        return;
      }

      await session_authentication_guard.admitProtectedRequest(request, reply);
    };

    this.app.addHook("onRoute", (routeOptions) => {
      // Readiness must remain observable before authentication is available.
      if (routeOptions.handler === readiness_endpoint.handle) {
        return;
      }

      const existingPreHandlers = routeOptions.preHandler;
      const priorPreHandlers =
        existingPreHandlers === undefined
          ? []
          : Array.isArray(existingPreHandlers)
            ? existingPreHandlers
            : [existingPreHandlers];

      routeOptions.preHandler = [
        csrfAdmission,
        sessionAdmission,
        ...priorPreHandlers,
      ];
    });

    //  FastifyApiRouteHandlers owns and registers the canonical API routes.
    api_route_handlers.registerRoutes(this.app);

    this.app.get("/ready", readiness_endpoint.handle);

    this.registrationFrozen = true;
  }
}
