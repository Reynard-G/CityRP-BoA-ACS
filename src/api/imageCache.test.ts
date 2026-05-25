import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@napi-rs/canvas', () => ({
  loadImage: vi.fn(),
}));

import { loadImage } from '@napi-rs/canvas';
import { _resetForTests, loadImageCached } from '@/api/imageCache.js';

const mockLoadImage = vi.mocked(loadImage);

describe('loadImageCached', () => {
  beforeEach(() => {
    _resetForTests();
    mockLoadImage.mockReset();
  });

  it('calls loadImage on cache miss', async () => {
    const fakeImage = { _tag: 'image-a' } as never;
    mockLoadImage.mockResolvedValue(fakeImage);

    const result = await loadImageCached('https://example.com/a.png');

    expect(mockLoadImage).toHaveBeenCalledOnce();
    expect(mockLoadImage).toHaveBeenCalledWith('https://example.com/a.png');
    expect(result).toBe(fakeImage);
  });

  it('returns cached image on second call without re-fetching', async () => {
    const fakeImage = { _tag: 'image-b' } as never;
    mockLoadImage.mockResolvedValue(fakeImage);

    await loadImageCached('https://example.com/b.png');
    const second = await loadImageCached('https://example.com/b.png');

    expect(mockLoadImage).toHaveBeenCalledOnce();
    expect(second).toBe(fakeImage);
  });

  it('uses separate cache entries for different URLs', async () => {
    const imgA = { _tag: 'a' } as never;
    const imgB = { _tag: 'b' } as never;
    mockLoadImage.mockResolvedValueOnce(imgA).mockResolvedValueOnce(imgB);

    const resultA = await loadImageCached('https://example.com/a.png');
    const resultB = await loadImageCached('https://example.com/b.png');

    expect(resultA).toBe(imgA);
    expect(resultB).toBe(imgB);
    expect(mockLoadImage).toHaveBeenCalledTimes(2);
  });

  it('re-fetches after TTL expires', async () => {
    const fakeImage = { _tag: 'fresh' } as never;
    mockLoadImage.mockResolvedValue(fakeImage);

    await loadImageCached('https://example.com/c.png');

    // Advance Date.now by 25 hours (TTL is 24 hours)
    const realNow = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(realNow + 25 * 60 * 60 * 1000);

    await loadImageCached('https://example.com/c.png');

    expect(mockLoadImage).toHaveBeenCalledTimes(2);
    vi.restoreAllMocks();
  });
});

