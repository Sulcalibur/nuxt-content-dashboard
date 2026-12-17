import { describe, expect, it } from 'vitest'
import {
  assetIcon,
  assetKind,
  assetMarkdown,
  fileExtension,
  fileName,
  isImagePath,
  isImageUrl,
  suggestImageAlt,
} from '../src/runtime/app/utils/assets'
import {
  DRAG_MIME,
  decodeDragPayload,
  encodeDragPayload,
  hasDragPayload,
} from '../src/runtime/app/utils/drag'

describe('asset helpers', () => {
  it('splits file names and extensions', () => {
    expect(fileName('photos/test.png')).toBe('test.png')
    expect(fileName('test.png')).toBe('test.png')
    expect(fileExtension('photos/test.PNG')).toBe('png')
    expect(fileExtension('README')).toBe('')
    expect(fileExtension('.gitignore')).toBe('')
  })

  it('recognises images and classifies other files', () => {
    expect(isImagePath('uploads/photo.webp')).toBe(true)
    expect(isImagePath('uploads/icon.svg')).toBe(true)
    expect(isImagePath('uploads/brochure.pdf')).toBe(false)
    expect(assetKind('a.png')).toBe('image')
    expect(assetKind('a.pdf')).toBe('pdf')
    expect(assetKind('a.mp3')).toBe('audio')
    expect(assetKind('a.mp4')).toBe('video')
    expect(assetKind('a.zip')).toBe('archive')
    expect(assetKind('a.docx')).toBe('file')
    expect(assetIcon('a.pdf')).toBe('i-lucide-file-text')
    expect(assetIcon('a.docx')).toBe('i-lucide-file')
  })

  it('recognises image URLs with a query string or hash', () => {
    expect(isImageUrl('https://cdn.example.com/a.JPG?width=400')).toBe(true)
    expect(isImageUrl('/uploads/a.png#top')).toBe(true)
    expect(isImageUrl('https://example.com/doc.pdf')).toBe(false)
    expect(isImageUrl('')).toBe(false)
  })

  it('writes image Markdown for pictures and links for other files', () => {
    expect(assetMarkdown({ url: '/uploads/a.png', path: 'photos/a.png' })).toEqual({
      text: '![a.png](/uploads/a.png)',
      caret: 24,
    })
    expect(assetMarkdown({ url: 'https://cdn.example.com/doc.pdf', path: 'docs/doc.pdf' })).toEqual({
      text: '[doc.pdf](https://cdn.example.com/doc.pdf)',
      caret: 42,
    })
  })

  it('supports accessibility options (alt text, decorative empty alt, and title)', () => {
    expect(suggestImageAlt('photos/sunset-over-london.jpg')).toBe('Sunset over london')
    expect(
      assetMarkdown(
        { url: '/uploads/a.png', path: 'photos/a.png' },
        { alt: 'Red sunset over the Thames', title: 'London evening' },
      ),
    ).toEqual({
      text: '![Red sunset over the Thames](/uploads/a.png "London evening")',
      caret: 62,
    })
    expect(
      assetMarkdown(
        { url: '/uploads/divider.png', path: 'divider.png' },
        { alt: 'Ignored when decorative', decorative: true },
      ),
    ).toEqual({
      text: '![](/uploads/divider.png)',
      caret: 25,
    })
  })
})

describe('drag payload', () => {
  it('round-trips an insert payload and clamps the caret', () => {
    const payload = { kind: 'insert' as const, text: '## Heading\n', caret: 3 }
    expect(decodeDragPayload(encodeDragPayload(payload))).toEqual(payload)
    expect(decodeDragPayload(JSON.stringify({ kind: 'insert', text: 'abc', caret: 99 }))).toEqual({
      kind: 'insert',
      text: 'abc',
      caret: 3,
    })
    expect(decodeDragPayload(JSON.stringify({ kind: 'insert', text: 'abc' }))).toEqual({
      kind: 'insert',
      text: 'abc',
      caret: 3,
    })
  })

  it('round-trips component and image payloads', () => {
    expect(decodeDragPayload(encodeDragPayload({ kind: 'component', name: 'smoke-note' }))).toEqual({
      kind: 'component',
      name: 'smoke-note',
    })
    expect(decodeDragPayload(encodeDragPayload({ kind: 'image' }))).toEqual({ kind: 'image' })
  })

  it('rejects anything malformed', () => {
    for (const data of [
      '',
      'not json',
      'null',
      '[]',
      '"text"',
      '{}',
      '{"kind":"insert"}',
      '{"kind":"insert","text":""}',
      '{"kind":"component","name":"not a name"}',
      '{"kind":"component","name":"<script>"}',
      '{"kind":"other"}',
    ]) {
      expect(decodeDragPayload(data), data).toBeNull()
    }
  })

  it('detects its own MIME type among drag types', () => {
    expect(hasDragPayload([DRAG_MIME])).toBe(true)
    expect(hasDragPayload(['Files'])).toBe(false)
    expect(hasDragPayload(undefined)).toBe(false)
  })
})
