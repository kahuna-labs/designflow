import type { FastifyReply } from "fastify";

export class ArtifactResponseAdapter {
  public static createArtifactResponse(approvedArtifact: {
    bytes: Uint8Array;
    filename: string;
    mimeType: string;
  }): {
    statusCode: 200;
    headers: {
      "Content-Type": string;
      "Content-Disposition": string;
    };
    body: Uint8Array;
  } {
    //
    const encodedFilename = encodeURIComponent(approvedArtifact.filename).replace(
      /[!'()*]/g,
      (character) =>
        `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
    );

    return {
      statusCode: 200,
      headers: {
        "Content-Type": approvedArtifact.mimeType,
        "Content-Disposition": `attachment; filename*=UTF-8''${encodedFilename}`,
      },
      body: approvedArtifact.bytes,
    };
  }

  public static send(
    approvedArtifact: {
      bytes: Uint8Array;
      filename: string;
      mimeType: string;
    },
    reply: FastifyReply,
  ): void {
    const response =
      ArtifactResponseAdapter.createArtifactResponse(approvedArtifact);

    reply
      .code(response.statusCode)
      .headers(response.headers)
      .send(response.body);
  }
}

//
