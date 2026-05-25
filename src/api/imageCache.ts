import { loadImage } from '@napi-rs/canvas';
import type { Image } from '@napi-rs/canvas';

const IMAGE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

const imageCache = new Map<string, { image: Image; expiresAt: number }>();

export async function loadImageCached(url: string): Promise<Image> {
  const cached = imageCache.get(url);
  if (cached && Date.now() < cached.expiresAt) return cached.image;

  const image = await loadImage(url);
  imageCache.set(url, { image, expiresAt: Date.now() + IMAGE_TTL_MS });
  return image;
}

export function _resetForTests(): void {
  imageCache.clear();
}
