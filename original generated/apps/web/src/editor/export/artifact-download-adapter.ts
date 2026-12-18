export class ArtifactDownloadAdapter {
  async downloadSuccessfulResponse(
    response: Response,
    capturedFilename: string,
  ): Promise<void> {
    //  Only a completed artifact response may be consumed or downloaded.
    if (response.status !== 200) {
      throw new Error(`Artifact download failed with HTTP ${response.status}.`);
    }

    const artifact = await response.blob();
    const objectUrl = URL.createObjectURL(artifact);
    const link = document.createElement("a");

    link.href = objectUrl;
    link.download = capturedFilename;
    document.body.appendChild(link);
    link.click();
    link.remove();

    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
  }
}
