import { imagePreviewSize } from "../../../../../packages/design-core/images/image-preview-size";
import type { ImageAssetInterface } from "../../data/api/image-asset-interface";
import type { DesignSize, ImageSourceIdentity } from "../../models/design-primitives";

export type CanvasImageAsset = {
  href: string;
  // Crop offsets and image placement stay in original-source pixels.
  width: number;
  height: number;
};

export type CanvasImagePlacement = DesignSize & { fitting: "contain" | "cover" };
export type CanvasImageDemand = ReadonlyMap<ImageSourceIdentity, readonly CanvasImagePlacement[]>;

type Preview = { longEdge: number; bytes: number };
type CachedImage = { preview: Preview; asset: CanvasImageAsset };
type Load = { controller: AbortController; preview?: Preview };

function resolutionTier(requested: number, original: number): number {
  return Math.min(original, 2 ** Math.ceil(Math.log2(Math.max(1, requested))));
}

export function planCanvasImagePreviews(
  sources: CanvasImageDemand,
  dimensions: ReadonlyMap<ImageSourceIdentity, DesignSize>,
  pixelScale: number,
  budget: number,
): Map<ImageSourceIdentity, Preview> {
  const candidates = [...sources].flatMap(([id, placements]) => {
    const source = dimensions.get(id);
    if (source === undefined) return [];
    const original = Math.max(source.width, source.height);
    let extent = 0;
    for (const { width, height, fitting } of placements) {
      const fit = fitting === "contain" ? Math.min : Math.max;
      extent = Math.max(extent, fit(width / source.width, height / source.height));
    }
    const requested = Math.min(original, extent * pixelScale * original);
    return [{ id, source, requested, original }];
  }).sort((left, right) => right.requested - left.requested);

  // The number of sources that can receive even a single RGBA pixel.
  const allowed = candidates.slice(0, Math.floor(budget / 4));
  const atDensity = (candidate: typeof allowed[number], density: number): Preview => {
    const { source, original, requested } = candidate;
    const longEdge = resolutionTier(density * requested, original);
    const size = imagePreviewSize(source, longEdge);
    return { longEdge, bytes: size.width * size.height * 4 };
  };

  let density = 1;
  if (allowed.reduce((total, item) => total + atDensity(item, 1).bytes, 0) > budget) {
    // Reduce pixel density for the whole viewport before dropping visible sources.
    let low = 0;
    let high = 1;
    for (let step = 0; step < 14; step++) {
      const middle = (low + high) / 2;
      if (allowed.reduce((total, item) => total + atDensity(item, middle).bytes, 0) > budget) high = middle;
      else low = middle;
    }
    density = low;
  }
  return new Map(allowed.map((item) => [item.id, atDensity(item, density)]));
}

export class CanvasImageCache {
  private demand: CanvasImageDemand = new Map();
  private pixelScale = 1;
  private budget = 0;
  private readonly dimensions = new Map<ImageSourceIdentity, DesignSize>();
  private readonly images = new Map<ImageSourceIdentity, CachedImage>();
  private imagesChanged = false;
  private readonly loading = new Map<ImageSourceIdentity, Load>();
  private readonly unavailable = new Map<ImageSourceIdentity, number>();
  private readonly listeners = new Set<() => void>();
  private snapshot: ReadonlyMap<string, CanvasImageAsset> = new Map();

  constructor(
    private readonly api: Pick<ImageAssetInterface, "readSourceMetadata" | "readCanvasPreview">,
    private readonly onError: (message: string) => void,
  ) {}

  getSnapshot = () => this.snapshot;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  update(demand: CanvasImageDemand, pixelScale: number, budget: number): void {
    this.demand = demand;
    this.pixelScale = pixelScale;
    this.budget = budget;
    for (const id of this.unavailable.keys()) if (!demand.has(id)) this.unavailable.delete(id);
    for (const id of this.dimensions.keys()) {
      if (this.dimensions.size <= 2048) break;
      if (!demand.has(id)) this.dimensions.delete(id);
    }
    this.refresh();
  }

  clear(): void {
    this.update(new Map(), 1, 0);
    this.dimensions.clear();
  }

  private remove(id: ImageSourceIdentity): void {
    const image = this.images.get(id);
    if (image === undefined) return;
    this.images.delete(id);
    this.imagesChanged = true;
    URL.revokeObjectURL(image.asset.href);
  }

  private publish(): void {
    if (!this.imagesChanged) return;
    this.imagesChanged = false;
    this.snapshot = new Map([...this.images].map(([id, { asset }]) => [id, asset]));
    for (const listener of this.listeners) listener();
  }

  private refresh(): void {
    const plan = planCanvasImagePreviews(this.demand, this.dimensions, this.pixelScale, this.budget);
    for (const [id, job] of this.loading) {
      if (!this.demand.has(id) || (job.preview && job.preview.longEdge !== plan.get(id)?.longEdge)) {
        job.controller.abort();
      }
    }

    let reserved = 0;
    for (const job of this.loading.values()) reserved += job.preview?.bytes ?? 0;
    for (const [id, image] of this.images) {
      const wanted = plan.get(id);
      if (wanted === undefined) this.remove(id);
      else reserved += image.preview.bytes;
    }

    for (const [id, preview] of plan) {
      if (this.loading.size >= 4) break;
      const image = this.images.get(id);
      if (image?.preview.longEdge === preview.longEdge || this.loading.has(id) ||
        this.unavailable.get(id) === preview.longEdge) continue;
      if (reserved + preview.bytes > this.budget && image !== undefined &&
        (image.preview.longEdge > preview.longEdge || reserved - image.preview.bytes + preview.bytes <= this.budget)) {
        this.remove(id);
        reserved -= image.preview.bytes;
      }
      if (reserved + preview.bytes > this.budget) continue;
      this.start(id, preview);
      reserved += preview.bytes;
    }

    for (const id of this.demand.keys()) {
      if (this.loading.size >= 4) break;
      if (!this.dimensions.has(id) && !this.loading.has(id) && this.unavailable.get(id) !== 0) this.start(id);
    }

    this.publish();
  }

  private start(id: ImageSourceIdentity, preview?: Preview): void {
    const controller = new AbortController();
    const { signal } = controller;
    this.loading.set(id, { controller, preview });
    void (async () => {
      try {
        if (preview === undefined) {
          const { width, height } = await this.api.readSourceMetadata(id, signal);
          if (!signal.aborted) this.dimensions.set(id, { width, height });
          return;
        }
        const blob = await this.api.readCanvasPreview(id, preview.longEdge, signal);
        if (signal.aborted) return;
        const size = this.dimensions.get(id)!;
        this.remove(id);
        this.images.set(id, { preview, asset: { ...size, href: URL.createObjectURL(blob) } });
        this.imagesChanged = true;
      } catch (error: unknown) {
        if (!signal.aborted) {
          this.unavailable.set(id, preview?.longEdge ?? 0);
          this.onError(error instanceof Error ? error.message : "Image loading failed.");
        }
      } finally {
        this.loading.delete(id);
        this.refresh();
      }
    })();
  }
}
