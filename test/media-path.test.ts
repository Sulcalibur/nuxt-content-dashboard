import { describe, expect, it } from 'vitest'
import {
  mediaContentType,
  mediaPublicUrl,
  sanitizeMediaName,
  uniqueMediaPath,
} from '../src/runtime/server/utils/media-path'

describe('sanitizeMediaName', () => {
  it('slugifies the name and lowercases the extension', () => {
    expect(sanitizeMediaName('My Photo (1).JPG')).toBe('my-photo-1.jpg')
    expect(sanitizeMediaName('Café Crème.png')).toBe('cafe-creme.png')
  })

  it('keeps only the last segment of a client path', () => {
    expect(sanitizeMediaName('C:\\Users\\me\\holiday.webp')).toBe('holiday.webp')
    expect(sanitizeMediaName('photos/holiday.webp')).toBe('holiday.webp')
  })

  it('falls back to "file" when nothing usable is left', () => {
    expect(sanitizeMediaName('日本語.png')).toBe('file.png')
    expect(sanitizeMediaName('')).toBe('file')
  })

  it('leaves a dotfile without an extension, so the allow-list rejects it', () => {
    expect(sanitizeMediaName('.png')).toBe('png')
  })

  it('keeps an unknown extension so the allow-list can reject it', () => {
    expect(sanitizeMediaName('script.EXE')).toBe('script.exe')
  })
})

describe('mediaContentType', () => {
  it('maps known extensions', () => {
    expect(mediaContentType('a/b/photo.JPG')).toBe('image/jpeg')
    expect(mediaContentType('clip.mp4')).toBe('video/mp4')
  })

  it('falls back to binary for anything else', () => {
    expect(mediaContentType('archive.zip')).toBe('application/octet-stream')
  })
})

describe('mediaPublicUrl', () => {
  it('joins a site-relative prefix', () => {
    expect(mediaPublicUrl('/uploads', 'photos/cat.png')).toBe(
      '/uploads/photos/cat.png',
    )
  })

  it('joins an absolute base URL', () => {
    expect(mediaPublicUrl('https://media.example.com/', 'cat.png')).toBe(
      'https://media.example.com/cat.png',
    )
  })

  it('encodes each segment', () => {
    expect(mediaPublicUrl('/uploads', 'my photos/cat & dog.png')).toBe(
      '/uploads/my%20photos/cat%20%26%20dog.png',
    )
  })
})

describe('uniqueMediaPath', () => {
  const taken = (...paths: string[]) => {
    const set = new Set(paths)
    return async (candidate: string) => set.has(candidate)
  }

  it('keeps the path when it is free', async () => {
    await expect(uniqueMediaPath('photos/cat.png', taken())).resolves.toBe(
      'photos/cat.png',
    )
  })

  it('adds a numeric suffix when the name is taken', async () => {
    await expect(
      uniqueMediaPath('photos/cat.png', taken('photos/cat.png')),
    ).resolves.toBe('photos/cat-2.png')
    await expect(
      uniqueMediaPath(
        'photos/cat.png',
        taken('photos/cat.png', 'photos/cat-2.png'),
      ),
    ).resolves.toBe('photos/cat-3.png')
  })

  it('suffixes a root-level file too', async () => {
    await expect(uniqueMediaPath('cat.png', taken('cat.png'))).resolves.toBe(
      'cat-2.png',
    )
  })

  it('gives up after a hundred tries', async () => {
    await expect(
      uniqueMediaPath('cat.png', async () => true),
    ).rejects.toThrow(/free file name/)
  })
})
