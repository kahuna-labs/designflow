export function downloadBlob(artifact: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(artifact);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;

  try {
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
  }
}

export class ArtifactDownloadAdapter {
  async downloadSuccessfulResponse(
    response: Response,
    capturedFilename: string,
  ): Promise<void> {
    // Only a completed artifact response may be consumed or downloaded.
    if (response.status !== 200) {
      throw new Error(`Artifact download failed with HTTP ${response.status}.`);
    }

    downloadBlob(await response.blob(), capturedFilename);
  }
}
