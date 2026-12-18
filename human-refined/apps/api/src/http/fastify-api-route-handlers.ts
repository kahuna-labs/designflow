import { validLayerCompatibility } from "../../../../packages/design-core/scene/layer-compatibility-validation.js";
import { maxImageSourceDimension } from "../../../../packages/design-core/images/image-preview-size.js";
import { createReadStream } from "node:fs";
import { join } from "node:path";
import { installedFontFamilies } from "../../../../packages/design-core/typography/server-font-library.js";
import { installGoogleFont, installLocalFont, maxFontBytes, previewGoogleFont, publicFontFamily, readGoogleFontCatalog, synchronizeGoogleFonts } from "../fonts/font-library.js";
import { Readable } from "node:stream";
import { resourceBudgets } from "../../../../packages/design-core/resources/resource-budgets.js";
import type { MultipartFile } from "@fastify/multipart";
import {
  PACKAGE_IMPORT_FILE_FIELD_NAME,
  PACKAGE_IMPORT_MAX_ARCHIVE_BYTES,
} from "../validation/boundaryRules.js";
import type {
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
} from "fastify";
import { z } from "zod";

import type { AccountRegistrationProcessor } from "../auth/account-registration-processor.js";
import type { AccountSessionManagementProcessor } from "../auth/account-session-management-processor.js";
import type { ApplicationServerToBrowserAuthenticatedPrincipalRelay } from "../auth/application-server-to-browser-authenticated-principal-relay.js";
import type { FastifySessionCookieAdapter } from "../auth/fastify-session-cookie-adapter.js";
import type { DesignDocumentOperationProcessor } from "../documents/design-document-operation-processor.js";
import type { DocumentLibraryRetrievalProcessor } from "../documents/document-library-retrieval-processor.js";
import type { SavedRevisionRetrievalProcessor } from "../documents/saved-revision-retrieval-processor.js";
import { ArtifactResponseAdapter } from "../exports/artifact-response-adapter.js";
import type { ExportJobCoordinator } from "../exports/export-job-coordinator.js";
import type { ImageAssetProcessor } from "../media/image-asset-processor.js";
import type { PackageExportProcessor } from "../packages/package-export-processor.js";
import type { PackageImportProcessor } from "../packages/package-import-processor.js";
import { FigmaFormatProcessor } from "../figma/figma-format-processor.js";
import type { PersonalTemplateProcessor } from "../templates/personal-template-processor.js";
import type { TemplateCollectionRetrievalProcessor } from "../templates/template-collection-retrieval-processor.js";

import type {
  CapturedDesignExportRequest,
  ExportStatusSseEvent,
} from "../contracts/exportContracts.js";
import type {
  AccountRegistrationTransportRequest,
  AcceptedExportTransportResponse,
  CreateDocumentTransportRequest,
  CreateTemplateTransportRequest,
  DocumentImageAssetsTransportResponse,
  DocumentLibraryTransportRow,
  ImageSourceDescriptorTransportResponse,
  ImportedDocumentTransportResponse,
  PackageExportTransportRequest,
  RenameDocumentTransportRequest,
  RenameTemplateTransportRequest,
  SaveDesignTransportRequest,
  SaveDesignTransportResponse,
  SavedDocumentTransportResponse,
  SignInTransportRequest,
  TemplateCandidateTransportRow,
} from "../contracts/transportSchemas.js";
import type { DesignCompositionSnapshot } from "../domain/designModels.js";
import type {
  AccountIdentity,
  AccountSessionIdentity,
  AuthoredDocumentIdentity,
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  ExportOperationIdentity,
  ImageSourceIdentity,
  PersonalTemplateIdentity,
  SavedRevisionIdentity,
  ServerValidatedAuthenticationEvidence,
} from "../domain/primitives.js";
import type {
  ExportEventsMediaType,
  PackageExportMediaType,
} from "../serialization/mediaTypes.js";

const documentIdSchema = z
  .string()
  .min(1)
  .transform((value) => value as AuthoredDocumentIdentity);

const revisionIdSchema = z
  .string()
  .min(1)
  .transform((value) => value as SavedRevisionIdentity);

const layerIdSchema = z
  .string()
  .min(1)
  .transform((value) => value as AuthoredDesignLayerIdentity);

const templateIdSchema = z
  .string()
  .min(1)
  .transform((value) => value as PersonalTemplateIdentity);

const sourceIdSchema = z
  .string()
  .min(1)
  .transform((value) => value as ImageSourceIdentity);

const exportOperationIdSchema = z
  .string()
  .min(1)
  .transform((value) => value as ExportOperationIdentity);

const registrationBodySchema: z.ZodType<AccountRegistrationTransportRequest> =
  z
    .object({
      email: z.string(),
      password: z.string(),
    })
    .strict();

const signInBodySchema: z.ZodType<SignInTransportRequest> = z
  .object({
    email: z.string(),
    password: z.string(),
  })
  .strict();

const designSnapshotSchema = z
  .object({
    pages: z.array(z.unknown()),
    pluginData: z.custom<NonNullable<DesignCompositionSnapshot["pluginData"]>>(
      value => validLayerCompatibility({ pluginData: value }),
    ).optional(),
    pluginRelaunchData: z.custom<NonNullable<DesignCompositionSnapshot["pluginRelaunchData"]>>(
      value => validLayerCompatibility({ pluginRelaunchData: value }),
    ).optional(),
    layers: z.record(z.unknown()),
    imageSourceIds: z.array(z.string()),
    componentDefinitions: z.record(z.unknown()),
    variantFamilies: z.record(z.unknown()),
    prototype: z
      .object({
        startFrameId: z.string().nullable(),
        interactions: z.record(z.unknown()),
      })
      .strict(),
  })
  .strict()
  .transform((value) => value as unknown as DesignCompositionSnapshot);

const saveDesignBodySchema: z.ZodType<
  SaveDesignTransportRequest,
  z.ZodTypeDef,
  unknown
> = z
  .object({
    baseRevisionId: revisionIdSchema,
    design: designSnapshotSchema,
  })
  .strict();

const createDocumentBodySchema: z.ZodType<
  CreateDocumentTransportRequest,
  z.ZodTypeDef,
  unknown
> = z.discriminatedUnion("kind", [
    z
      .object({
        kind: z.literal("blank"),
        name: z.string(),
      })
      .strict(),
    z
      .object({
        kind: z.literal("from-template"),
        name: z.string(),
        templateId: templateIdSchema,
      })
      .strict(),
    z
      .object({
        kind: z.literal("save-as-new"),
        name: z.string(),
        design: designSnapshotSchema,
      })
      .strict(),
  ]);

const renameDocumentBodySchema: z.ZodType<RenameDocumentTransportRequest> =
  z
    .object({
      name: z.string(),
    })
    .strict();

const renameTemplateBodySchema: z.ZodType<RenameTemplateTransportRequest> =
  z
    .object({
      name: z.string(),
    })
    .strict();

const createTemplateBodySchema: z.ZodType<
  CreateTemplateTransportRequest,
  z.ZodTypeDef,
  unknown
> = z
    .object({
      sourceDocumentId: documentIdSchema,
      revisionId: revisionIdSchema,
      name: z.string(),
    })
    .strict();

const packageExportBodySchema: z.ZodType<
  PackageExportTransportRequest,
  z.ZodTypeDef,
  unknown
> = z
  .object({
    documentId: documentIdSchema,
    revisionId: revisionIdSchema,
    filename: z.string(),
  })
  .strict();

const exportSettingsSchema = z.discriminatedUnion("format", [
  z
    .object({
      preset: z.custom<import("../../../../packages/design-core/types/layer-compatibility.js").LayerExportPreset>(value => validLayerCompatibility({ exportPresets: [value] })).optional(),
      format: z.literal("png"),
      scale: z.number().finite().positive(),
    })
    .strict(),
  z
    .object({
      preset: z.custom<import("../../../../packages/design-core/types/layer-compatibility.js").LayerExportPreset>(value => validLayerCompatibility({ exportPresets: [value] })).optional(),
      format: z.literal("svg"),
    })
    .strict(),
  z
    .object({
      preset: z.custom<import("../../../../packages/design-core/types/layer-compatibility.js").LayerExportPreset>(value => validLayerCompatibility({ exportPresets: [value] })).optional(),
      format: z.literal("pdf"),
    })
    .strict(),
  z.object({ format: z.literal("jpg"), scale: z.number().finite().positive(), preset: z.custom<import("../../../../packages/design-core/types/layer-compatibility.js").LayerExportPreset>(value => validLayerCompatibility({ exportPresets: [value] })).optional() }).strict(),
]);

const exportRequestBodySchema: z.ZodType<
  CapturedDesignExportRequest,
  z.ZodTypeDef,
  unknown
> = z
  .object({
    documentId: documentIdSchema,
    revisionId: revisionIdSchema,
    targets: z.array(
      z
        .object({
          layerId: layerIdSchema,
        })
        .strict(),
    ),
    pageId: z.string().min(1).transform((value) => value as AuthoredDesignPageIdentity).optional(),
    settings: exportSettingsSchema,
    filename: z.string(),
    mimeType: z.string(),
  })
  .strict()
  .refine((request) => request.pageId === undefined ||
    (request.targets.length === 0 && request.settings.format !== "pdf"),
    { message: "Entire-page export requires PNG or SVG and no layer targets." });

const documentParamsSchema = z
  .object({
    document_id: documentIdSchema,
  })
  .strict();

const documentRevisionParamsSchema = z
  .object({
    document_id: documentIdSchema,
    revision_id: revisionIdSchema,
  })
  .strict();

const documentAndSourceParamsSchema = z
  .object({
    document_id: documentIdSchema,
    source_id: sourceIdSchema,
  })
  .strict();

const sourceParamsSchema = z
  .object({
    source_id: sourceIdSchema,
  })
  .strict();

const templateParamsSchema = z
  .object({
    template_id: templateIdSchema,
  })
  .strict();

const exportOperationParamsSchema = z
  .object({
    export_operation_id: exportOperationIdSchema,
  })
  .strict();

const packageExportMediaType: PackageExportMediaType = "application/zip";
const exportEventsMediaType: ExportEventsMediaType = "text/event-stream";
const maximumImageSourceBytes = 20_971_520;
// Let the processor receive the first over-limit byte and report the image
// source boundary error; the multipart parser still bounds larger uploads.
const maximumImageSourceMultipartBytes = maximumImageSourceBytes + 2;

type AuthenticatedPrincipal = NonNullable<
  FastifyRequest["authenticatedPrincipal"]
>;

function authenticatedPrincipalFromRequest(
  request: FastifyRequest,
): AuthenticatedPrincipal {
  const principal = request.authenticatedPrincipal;
  if (principal === undefined) {
    throw new Error("The request has no admitted authenticated principal.");
  }

  return principal;
}

function authenticationEvidenceFromRequest(
  request: FastifyRequest,
): ServerValidatedAuthenticationEvidence {
  // Related component flows: ABReqId42, ABReqId44, ABReqId47, ABReqId49, ABReqId51, ABReqId53, ABReqId55, ABReqId57, ABReqId59, ABReqId61, ABReqId75, ABReqId80, ABReqId81, ABReqId83, ABReqId95, ABReqId214, ABReqId217, ABReqId218, ABReqId226, ABReqId227, ABReqId228, ABReqId230, ABReqId232, ABReqId242, ABReqId245, ABReqId247, ABReqId249, ABReqId251, ABReqId253, ABReqId255, ABReqId262, ABReqId264, ABReqId271, ABReqId272, ABReqId274, ABReqId275, ABReqId276, ABReqId277, ABReqId278, ABReqId279, ABReqId280, ABReqId281, ABReqId282, ABReqId283, ABReqId284, ABReqId285, ABReqId286, ABReqId287, ABReqId288, ABReqId289, ABReqId290, ABReqId291
  return authenticatedPrincipalFromRequest(request).authenticationEvidence;
}

function authenticatedAccountIdFromRequest(
  request: FastifyRequest,
): AccountIdentity {
  // Related component flows: ABReqId42, ABReqId95, ABReqId200, ABReqId251, ABReqId264, ABReqId274, ABReqId277
  return authenticatedPrincipalFromRequest(request).accountId;
}

function authenticatedSessionIdFromRequest(
  request: FastifyRequest,
): AccountSessionIdentity {
  // Related component flow: ABReqId272
  const sessionId = request.authenticatedSessionId;
  if (sessionId === undefined || sessionId.length === 0) {
    throw new Error("The request has no admitted authenticated session.");
  }

  return sessionId;
}

function multipartFileFromUnknown(value: unknown): MultipartFile {
  if (
    typeof value !== "object" ||
    value === null ||
    typeof Reflect.get(value, "filename") !== "string" ||
    typeof Reflect.get(value, "mimetype") !== "string" ||
    typeof Reflect.get(value, "toBuffer") !== "function"
  ) {
    throw new Error("The multipart request does not contain a valid file.");
  }

  return value as MultipartFile;
}

async function readMultipartFile(
  request: FastifyRequest,
  maxFileSize?: number,
): Promise<MultipartFile> {
  // FastifyRouteRegistrationHost registers @fastify/multipart before these routes.
  const file =
    maxFileSize === undefined
      ? await request.file()
      : await request.file({ limits: { fileSize: maxFileSize } });

  if (file === undefined) {
    throw new Error("The multipart request does not contain a file.");
  }

  return multipartFileFromUnknown(file);
}

function encodedAttachmentFilename(filename: string): string {
  return encodeURIComponent(filename).replace(
    /[!'()*]/g,
    (character) =>
      `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function encodeServerSentEvent(event: ExportStatusSseEvent): string {
  return `event: ${event.event}\nid: ${event.id}\ndata: ${JSON.stringify(event.data)}\n\n`;
}

function sessionEvidenceForCurrentSession(
  request: FastifyRequest,
  sessionCookieAdapter: FastifySessionCookieAdapter,
): string | undefined {
  return sessionCookieAdapter.readSessionEvidence(request);
}

export class FastifyApiRouteHandlers {
  public constructor(
    private readonly accountRegistrationProcessor: AccountRegistrationProcessor,
    private readonly accountSessionManagementProcessor: AccountSessionManagementProcessor,
    private readonly authenticatedPrincipalRelay: ApplicationServerToBrowserAuthenticatedPrincipalRelay,
    private readonly sessionCookieAdapter: FastifySessionCookieAdapter,
    private readonly designDocumentOperationProcessor: DesignDocumentOperationProcessor,
    private readonly documentLibraryRetrievalProcessor: DocumentLibraryRetrievalProcessor,
    private readonly savedRevisionRetrievalProcessor: SavedRevisionRetrievalProcessor,
    private readonly exportJobCoordinator: ExportJobCoordinator,
    private readonly imageAssetProcessor: ImageAssetProcessor,
    private readonly packageExportProcessor: PackageExportProcessor,
    private readonly packageImportProcessor: PackageImportProcessor,
    private readonly personalTemplateProcessor: PersonalTemplateProcessor,
    private readonly templateCollectionRetrievalProcessor: TemplateCollectionRetrievalProcessor,
  ) {}

  public registerRoutes(app: FastifyInstance): void {
    app.get("/api/fonts", async () => ({ families: installedFontFamilies().map(publicFontFamily) }));
    app.get("/api/fonts/google", async () => {
      const { revision, families } = await readGoogleFontCatalog();
      return { revision, families: families.map(({ id, name }) => ({ id, name })) };
    });
    app.post("/api/fonts/google/sync", async (_request, reply) => {
      try {
        const { revision, families } = await synchronizeGoogleFonts();
        return { revision, families: families.map(({ id, name }) => ({ id, name })) };
      } catch (error) {
        return reply.code(502).send({ code: "FONT_SYNC_FAILED", message: (error as Error).message });
      }
    });
    app.get("/api/fonts/google/preview/:id", async (request, reply) => {
      const { id } = z.object({ id: z.string().regex(/^[a-z0-9]+$/u) }).parse(request.params);
      try {
        const font = await previewGoogleFont(id);
        const mediaType = font.extension === ".woff2" ? "font/woff2" : font.extension === ".otf" ? "font/otf" : "font/ttf";
        return reply.header("Cache-Control", "private, max-age=86400").type(mediaType).send(font.bytes);
      } catch (error) {
        return reply.code(422).send({ code: "FONT_PREVIEW_FAILED", message: (error as Error).message });
      }
    });
    app.post("/api/fonts/google/install", async (request, reply) => {
      const { id } = z.object({ id: z.string().regex(/^[a-z0-9]+$/u) }).strict().parse(request.body);
      try {
        return publicFontFamily(await installGoogleFont(id));
      } catch (error) {
        return reply.code(422).send({ code: "FONT_INSTALL_FAILED", message: (error as Error).message });
      }
    });
    app.post("/api/fonts/local", async (request, reply) => {
      try {
        const file = await readMultipartFile(request, maxFontBytes);
        return publicFontFamily(await installLocalFont(await file.toBuffer(), file.filename));
      } catch (error) {
        return reply.code(422).send({ code: "FONT_INSTALL_FAILED", message: (error as Error).message });
      }
    });
    app.get("/api/fonts/:familyId/:faceId", async (request, reply) => {
      const { familyId, faceId } = z.object({ familyId: z.string(), faceId: z.string() }).parse(request.params);
      const family = installedFontFamilies().find((item) => item.id === familyId);
      const face = family?.faces.find((item) => item.id === faceId);
      const license = faceId === "license" ? family?.license : undefined;
      if (!family || (!face && !license)) {
        return reply.code(404).send({ code: "RESOURCE_NOT_FOUND", message: "The font resource is unavailable." });
      }
      const filename = face?.filename ?? license!;
      const mediaType = license ? "text/plain; charset=utf-8"
        : filename.endsWith(".woff2") ? "font/woff2" : filename.endsWith(".otf") ? "font/otf" : "font/ttf";
      return reply.header("Cache-Control", face ? "private, max-age=31536000, immutable" : "private, max-age=0")
        .type(mediaType).send(createReadStream(join(family.directory, filename)));
    });
    app.get("/api/resource-budgets", async (_request, reply) => reply.send(resourceBudgets));
    // FastifyRouteRegistrationHost binds the applicable session and CSRF guards before serving these routes.
    app.post("/api/accounts", async (request, reply) => {
      // 
      const input = registrationBodySchema.parse(request.body);
      await this.accountRegistrationProcessor.registerAccount(
        input.email,
        input.password,
      );
      return reply.code(201).send();
    });

    app.post("/api/auth/sign-in", (request, reply) =>
      this.signIn(request, reply),
    );

    app.post("/api/auth/sign-out", async (request, reply) => {
      // 
      const sessionId = authenticatedSessionIdFromRequest(request);
      await this.accountSessionManagementProcessor.signOut(sessionId);
      this.sessionCookieAdapter.clearSessionCookie(reply);
      return reply.code(204).send();
    });

    app.get("/api/auth/session", async (request, reply) => {
      // 
      const sessionEvidence = sessionEvidenceForCurrentSession(
        request,
        this.sessionCookieAdapter,
      );
      const principal =
        await this.authenticatedPrincipalRelay.resolveCurrentSession(
          sessionEvidence,
        );
      return reply.send(principal);
    });

    app.get("/api/documents", async (request, reply) => {
      // 
      const evidence = authenticationEvidenceFromRequest(request);
      const accountId = authenticatedAccountIdFromRequest(request);

      const candidates: DocumentLibraryTransportRow[] =
        await this.documentLibraryRetrievalProcessor.retrieveCandidates(
          evidence,
          accountId,
        );
      return reply.send(candidates);
    });

    app.post("/api/documents", async (request, reply) => {
      // 
      const input = createDocumentBodySchema.parse(request.body);
      const accountId = authenticatedAccountIdFromRequest(request);
      const evidence = authenticationEvidenceFromRequest(request);
      const created = await this.designDocumentOperationProcessor.createDocument(
        input,
        accountId,
        evidence,
      );
      return reply.code(201).send(created);
    });

    app.get("/api/documents/:document_id", async (request, reply) => {
      // 
      const { document_id: documentId } = documentParamsSchema.parse(
        request.params,
      );
      const savedDocument: SavedDocumentTransportResponse =
        await this.savedRevisionRetrievalProcessor.readSelectedDocument(
          documentId,
          authenticationEvidenceFromRequest(request),
        );
      return reply.send(savedDocument);
    });

    app.get(
      "/api/documents/:document_id/revisions/:revision_id",
      async (request, reply) => {
        // 
        const { document_id: documentId, revision_id: revisionId } =
          documentRevisionParamsSchema.parse(request.params);
        const savedRevision: SavedDocumentTransportResponse =
          await this.savedRevisionRetrievalProcessor.readSavedRevision(
            documentId,
            revisionId,
            authenticationEvidenceFromRequest(request),
          );
        return reply.send(savedRevision);
      },
    );

    app.patch(
      "/api/documents/:document_id/design",
      async (request, reply) => {
        // 
        const { document_id: documentId } = documentParamsSchema.parse(
          request.params,
        );
        return reply.send(
          await this.handleSaveDesign(
            documentId,
            saveDesignBodySchema.parse(request.body),
            authenticationEvidenceFromRequest(request),
          ),
        );
      },
    );

    app.patch("/api/documents/:document_id", async (request, reply) => {
      // 
      const { document_id: documentId } = documentParamsSchema.parse(
        request.params,
      );
      const input = renameDocumentBodySchema.parse(request.body);
      await this.designDocumentOperationProcessor.renameDocument(
        documentId,
        input,
        authenticationEvidenceFromRequest(request),
      );
      return reply.code(204).send();
    });

    app.post(
      "/api/documents/:document_id/duplicate",
      async (request, reply) => {
        // 
        const { document_id: documentId } = documentParamsSchema.parse(
          request.params,
        );
        z.object({}).strict().parse(request.body);
        await this.designDocumentOperationProcessor.duplicateDocument(
          documentId,
          authenticationEvidenceFromRequest(request),
        );
        return reply.code(204).send();
      },
    );

    app.delete("/api/documents/:document_id", async (request, reply) => {
      // 
      const { document_id: documentId } = documentParamsSchema.parse(
        request.params,
      );
      await this.designDocumentOperationProcessor.deleteDocument({
        documentId,
        authenticationEvidence: authenticationEvidenceFromRequest(request),
      });
      return reply.code(204).send();
    });

    app.post(
      "/api/documents/:document_id/assets/images",
      async (request, reply) => {
        // 
        const { document_id: documentId } = documentParamsSchema.parse(
          request.params,
        );
        const file = await readMultipartFile(
          request,
          maximumImageSourceMultipartBytes,
        );
        const accepted: ImageSourceDescriptorTransportResponse =
          await this.acceptImageSource(
            documentId,
            authenticationEvidenceFromRequest(request),
            file,
          );
        return reply.code(201).send(accepted);
      },
    );

    app.get(
      "/api/documents/:document_id/assets/images",
      async (request, reply) => {
        // 
        const { document_id: documentId } = documentParamsSchema.parse(
          request.params,
        );
        const assets: DocumentImageAssetsTransportResponse =
          await this.imageAssetProcessor.listDocumentSources(
            documentId,
            authenticationEvidenceFromRequest(request),
          );
        return reply.send(assets);
      },
    );

    this.registerImageSourceRemovalRoute(app);
    this.registerImageSourceMetadataRoute(app);
    this.registerImageSourceContentRoute(app);
    this.registerTemplateCollectionRoute(app);
    this.registerTemplateCreationRoute(app);
    this.registerTemplateRenameRoute(app);
    this.registerTemplateDeletionRoute(app);

    app.post("/api/packages/export", async (request, reply) => {
      // 
      const input = packageExportBodySchema.parse(request.body);

      const bytes = await this.packageExportProcessor.exportPackage(
        input,
        authenticationEvidenceFromRequest(request),
      );
      const disposition = `attachment; filename*=UTF-8''${encodedAttachmentFilename(input.filename)}`;
      return reply
        .code(200)
        .type(packageExportMediaType)
        .header("Content-Disposition", disposition)
        .send(bytes);
    });

    app.post("/api/packages/import", async (request, reply) => {
      // 
      const file = await readMultipartFile(
        request,
        PACKAGE_IMPORT_MAX_ARCHIVE_BYTES,
      );
      z.literal(PACKAGE_IMPORT_FILE_FIELD_NAME).parse(file.fieldname);
      const packageBytes = await file.toBuffer();

      const imported: ImportedDocumentTransportResponse =
        await this.packageImportProcessor.importPackage(
          packageBytes,
          authenticatedAccountIdFromRequest(request),
          authenticationEvidenceFromRequest(request),
        );
      return reply.code(201).send(imported);
    });

    app.post("/api/figma/import", async (request, reply) => {
      const file = await readMultipartFile(request, PACKAGE_IMPORT_MAX_ARCHIVE_BYTES);
      z.literal(PACKAGE_IMPORT_FILE_FIELD_NAME).parse(file.fieldname);
      const imported = await new FigmaFormatProcessor(this.packageImportProcessor, this.packageExportProcessor).importFile(
        await file.toBuffer(), file.filename, authenticatedAccountIdFromRequest(request), authenticationEvidenceFromRequest(request),
      );
      return reply.code(201).send(imported);
    });

    app.post("/api/figma/export", async (request, reply) => {
      const input = packageExportBodySchema.parse(request.body);
      const bytes = await new FigmaFormatProcessor(this.packageImportProcessor, this.packageExportProcessor).exportFile(input, authenticationEvidenceFromRequest(request));
      return reply.code(200).type("application/octet-stream").header("Content-Disposition", `attachment; filename*=UTF-8''${encodedAttachmentFilename(input.filename)}`).send(bytes);
    });

    app.post("/api/exports", async (request, reply) => {
      // 
      const input = exportRequestBodySchema.parse(request.body);
      const accepted: AcceptedExportTransportResponse =
        await this.submitExport(
          input,
          authenticationEvidenceFromRequest(request),
        );
      return reply.code(202).send(accepted);
    });

    app.get(
      "/api/exports/:export_operation_id/events",
      async (request, reply) => {
        // 
        const { export_operation_id: operationId } =
          exportOperationParamsSchema.parse(request.params);
        const rawLastEventId = request.headers["last-event-id"];
        if (
          rawLastEventId !== undefined &&
          typeof rawLastEventId !== "string"
        ) {
          throw new Error("The Last-Event-ID header must be a single string.");
        }
        const lastEventId = rawLastEventId ?? null;
        const events = this.exportJobCoordinator.publishAndReplayEvents(
          operationId,
          lastEventId,
          authenticationEvidenceFromRequest(request),
        );
        const responseStream = Readable.from(
          (async function* () {
            for await (const event of events) {
              yield encodeServerSentEvent(event);
            }
          })(),
        );

        return reply
          .type(exportEventsMediaType)
          .header("Cache-Control", "no-cache")
          .send(responseStream);
      },
    );

    this.registerExportArtifactRoute(app);
  }

  public async acceptImageSource(
    documentId: AuthoredDocumentIdentity,
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
    file: unknown,
  ): Promise<ImageSourceDescriptorTransportResponse> {
    // 
    const multipartFile = multipartFileFromUnknown(file);
    const bytes = await multipartFile.toBuffer();
    return this.imageAssetProcessor.acceptSource({
      documentId,
      filename: multipartFile.filename,
      submittedMediaType: multipartFile.mimetype,
      bytes,
      authenticationEvidence,
    });
  }

  public handleSaveDesign(
    documentId: AuthoredDocumentIdentity,
    body: SaveDesignTransportRequest,
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): Promise<SaveDesignTransportResponse> {
    // 
    return this.designDocumentOperationProcessor.saveDesign(
      documentId,
      body,
      authenticationEvidence,
    );
  }

  public submitExport(
    body: CapturedDesignExportRequest,
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): Promise<AcceptedExportTransportResponse> {
    // 
    return this.exportJobCoordinator.submitExport(body, authenticationEvidence);
  }

  public registerImageSourceRemovalRoute(app: FastifyInstance): void {
    app.delete(
      "/api/documents/:document_id/assets/images/:source_id",
      async (request, reply) => {
        // 
        const { document_id: documentId, source_id: sourceId } =
          documentAndSourceParamsSchema.parse(request.params);
        await this.imageAssetProcessor.removeSource(
          documentId,
          sourceId,
          authenticationEvidenceFromRequest(request),
        );
        return reply.code(204).send();
      },
    );
  }

  private registerImageSourceMetadataRoute(app: FastifyInstance): void {
    app.get(
      "/api/image-sources/:source_id/metadata",
      async (request, reply) => {
        // 
        const { source_id: sourceId } = sourceParamsSchema.parse(
          request.params,
        );
        const metadata =
          await this.imageAssetProcessor.readSourceMetadata(
            sourceId,
            authenticationEvidenceFromRequest(request),
          );
        return reply.send(metadata);
      },
    );
  }

  private registerImageSourceContentRoute(app: FastifyInstance): void {
    app.get("/api/image-sources/:source_id/thumbnail", async (request, reply) => {
      const { source_id: sourceId } = sourceParamsSchema.parse(request.params);
      const bytes = await this.imageAssetProcessor.readThumbnail(sourceId, authenticationEvidenceFromRequest(request));
      return reply.type("image/png").header("Cache-Control", "private, max-age=3600").send(bytes);
    });
    app.get("/api/image-sources/:source_id/preview", async (request, reply) => {
      const { source_id: sourceId } = sourceParamsSchema.parse(request.params);
      const { longEdge } = z.object({
        longEdge: z.coerce.number().int().min(1).max(maxImageSourceDimension),
      }).strict().parse(request.query);
      const bytes = await this.imageAssetProcessor.readCanvasPreview(sourceId, longEdge, authenticationEvidenceFromRequest(request));
      return reply.type("image/webp").header("Cache-Control", "private, no-store").send(bytes);
    });
    app.get(
      "/api/image-sources/:source_id/content",
      async (request, reply) => {
        // 
        const { source_id: sourceId } = sourceParamsSchema.parse(
          request.params,
        );

        // Related component flows: ABReqId57, ABReqId285
        const content = await this.imageAssetProcessor.readSourceBytes(
          sourceId,
          authenticationEvidenceFromRequest(request),
        );
        return reply.type(content.mediaType).send(content.bytes);
      },
    );
  }

  public registerTemplateCollectionRoute(app: FastifyInstance): void {
    app.get("/api/templates", async (request, reply) => {
      // 
      const candidates: TemplateCandidateTransportRow[] =
        await this.templateCollectionRetrievalProcessor.retrieveCandidates(
          authenticationEvidenceFromRequest(request),
        );
      return reply.send(candidates);
    });
  }

  public registerTemplateCreationRoute(app: FastifyInstance): void {
    app.post("/api/templates", async (request, reply) => {
      // 
      const input = createTemplateBodySchema.parse(request.body);
      await this.personalTemplateProcessor.createTemplateFromSavedRevision(
        input,
        authenticationEvidenceFromRequest(request),
      );
      return reply.code(204).send();
    });
  }

  public registerTemplateRenameRoute(app: FastifyInstance): void {
    app.patch(
      "/api/templates/:template_id",
      async (request, reply) => {
        // 
        const { template_id: templateId } = templateParamsSchema.parse(
          request.params,
        );
        const input = renameTemplateBodySchema.parse(request.body);
        await this.personalTemplateProcessor.renameTemplate(
          templateId,
          input,
          authenticationEvidenceFromRequest(request),
        );
        return reply.code(204).send();
      },
    );
  }

  public registerTemplateDeletionRoute(app: FastifyInstance): void {
    app.delete(
      "/api/templates/:template_id",
      async (request, reply) => {
        // 
        const { template_id: templateId } = templateParamsSchema.parse(
          request.params,
        );
        await this.personalTemplateProcessor.deleteTemplate(
          templateId,
          authenticationEvidenceFromRequest(request),
        );
        return reply.code(204).send();
      },
    );
  }

  public registerExportArtifactRoute(app: FastifyInstance): void {
    app.get(
      "/api/exports/:export_operation_id/artifact",
      async (request, reply) => {
        // 
        const { export_operation_id: operationId } =
          exportOperationParamsSchema.parse(request.params);
        await this.retrieveExportArtifact(
          operationId,
          request,
          reply,
        );
      },
    );
  }

  public async retrieveExportArtifact(
    exportOperationId: ExportOperationIdentity,
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> {
    // 
    const artifact =
      await this.exportJobCoordinator.readAuthorizedArtifact(
        exportOperationId,
        authenticationEvidenceFromRequest(request),
      );

    if (artifact === null) {
      reply.code(404).send();
      return;
    }

    // Related component flow: ABReqId290
    ArtifactResponseAdapter.send(artifact, reply);
  }

  public async signIn(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> {
    // 
    const credentials = signInBodySchema.parse(
      request.body,
    ) as SignInTransportRequest;
    const result =
      await this.accountSessionManagementProcessor.signIn(credentials);
    this.sessionCookieAdapter.setSessionCookie(reply, result.sessionToken);
    reply.code(204).send();
  }
}

// Related component flows: ABReqId42, ABReqId44, ABReqId47, ABReqId49, ABReqId51, ABReqId53, ABReqId55, ABReqId57, ABReqId59, ABReqId61, ABReqId80, ABReqId81, ABReqId83, ABReqId95, ABReqId193, ABReqId197, ABReqId200, ABReqId214, ABReqId217, ABReqId218, ABReqId226, ABReqId227, ABReqId228, ABReqId230, ABReqId232, ABReqId247, ABReqId249, ABReqId251, ABReqId253, ABReqId255, ABReqId262, ABReqId264, ABReqId274, ABReqId275, ABReqId276, ABReqId277, ABReqId278, ABReqId279, ABReqId280, ABReqId281, ABReqId282, ABReqId283, ABReqId284, ABReqId285, ABReqId286, ABReqId287, ABReqId288, ABReqId289, ABReqId290, ABReqId291

// 
