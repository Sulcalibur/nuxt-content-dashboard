import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { ResolvedMediaS3Destination } from '../src/runtime/server/utils/media-config'
import {
  deleteMedia,
  listMedia,
  mediaExists,
  resetMediaClients,
  uploadMedia,
} from '../src/runtime/server/utils/media'

// The S3 driver against the real AWS SDK and a fake S3 endpoint that answers
// with the XML the SDK expects. This covers what the mocked tests cannot: the
// SDK's own request signing and response parsing. The endpoint stands in for
// R2 (region "auto", a custom endpoint), not for any particular provider.
interface Received {
  method: string
  url: string
  headers: IncomingMessage['headers']
}

const LIST_XML = `<?xml version="1.0" encoding="UTF-8"?>
<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
  <Name>site-media</Name>
  <Prefix>images/</Prefix>
  <KeyCount>3</KeyCount>
  <MaxKeys>1000</MaxKeys>
  <IsTruncated>false</IsTruncated>
  <Contents>
    <Key>images/photos/cat.png</Key>
    <LastModified>2026-01-02T03:04:05.000Z</LastModified>
    <ETag>&quot;d41d8cd98f00b204e9800998ecf8427e&quot;</ETag>
    <Size>12</Size>
    <StorageClass>STANDARD</StorageClass>
  </Contents>
  <Contents>
    <Key>images/notes.txt</Key>
    <LastModified>2026-01-02T03:04:05.000Z</LastModified>
    <ETag>&quot;d41d8cd98f00b204e9800998ecf8427e&quot;</ETag>
    <Size>3</Size>
    <StorageClass>STANDARD</StorageClass>
  </Contents>
  <Contents>
    <Key>images/</Key>
    <LastModified>2026-01-02T03:04:05.000Z</LastModified>
    <ETag>&quot;d41d8cd98f00b204e9800998ecf8427e&quot;</ETag>
    <Size>0</Size>
    <StorageClass>STANDARD</StorageClass>
  </Contents>
</ListBucketResult>`

const received: Received[] = []
const server = createServer((request: IncomingMessage, response: ServerResponse) => {
  received.push({
    method: request.method ?? '',
    url: request.url ?? '',
    headers: request.headers,
  })
  // The SDK addresses the bucket as `/site-media/` for a list and
  // `/site-media/<key>` for an object.
  const path = (request.url ?? '').split('?')[0]?.replace(/\/$/, '')

  if (request.method === 'GET' && path === '/site-media') {
    response.writeHead(200, { 'content-type': 'application/xml' }).end(LIST_XML)
    return
  }
  if (request.method === 'HEAD') {
    if (path === '/site-media/images/photos/cat.png') {
      response.writeHead(200, { 'content-length': '12' }).end()
    } else {
      response.writeHead(404).end()
    }
    return
  }
  if (request.method === 'PUT') {
    // Drain the body before answering, or the client sees a reset connection.
    request.resume()
    request.on('end', () => response.writeHead(200, { etag: '"abc"' }).end())
    return
  }
  if (request.method === 'DELETE') {
    response.writeHead(204).end()
    return
  }
  response.writeHead(405).end()
})

let port = 0

function destination(): ResolvedMediaS3Destination {
  return {
    id: 'r2',
    label: 'Cloudflare R2',
    driver: 's3',
    bucket: 'site-media',
    prefix: 'images',
    endpoint: `http://127.0.0.1:${port}`,
    region: 'auto',
    publicUrl: 'https://media.example.com',
    accessKeyId: 'key-id',
    secretAccessKey: 'secret',
  }
}

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as AddressInfo).port
})

afterAll(async () => {
  resetMediaClients()
  server.closeAllConnections()
  await new Promise<void>((resolve) => server.close(() => resolve()))
})

beforeEach(() => {
  received.length = 0
  resetMediaClients()
})

/** The request path without the SDK's query string (it adds `x-id=<Operation>`). */
function requestPath(index: number): string {
  return (received[index]?.url ?? '').split('?')[0] ?? ''
}

describe('s3 driver against a fake S3 endpoint', () => {
  it('lists the objects under the prefix and signs the request', async () => {
    const listing = await listMedia(destination())

    expect(listing).toEqual({
      truncated: false,
      directories: ['photos'],
      media: [
        {
          path: 'photos/cat.png',
          url: 'https://media.example.com/images/photos/cat.png',
          size: 12,
          modified: '2026-01-02T03:04:05.000Z',
        },
      ],
    })

    const [request] = received
    expect(request?.method).toBe('GET')
    expect(request?.url).toContain('list-type=2')
    expect(request?.url).toContain('prefix=images%2F')
    // SigV4 with the R2 region, against the custom endpoint.
    expect(request?.headers.authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=key-id\/\d{8}\/auto\/s3\/aws4_request/,
    )
  })

  it('uploads with a content type and no optional checksum header', async () => {
    const uploaded = await uploadMedia(destination(), {
      path: 'photos/dog.webp',
      data: new Uint8Array([1, 2, 3]),
    })

    expect(uploaded).toMatchObject({
      path: 'photos/dog.webp',
      url: 'https://media.example.com/images/photos/dog.webp',
      size: 3,
    })

    const [request] = received
    expect(request?.method).toBe('PUT')
    expect(requestPath(0)).toBe('/site-media/images/photos/dog.webp')
    expect(request?.headers['content-type']).toBe('image/webp')
    expect(request?.headers['cache-control']).toContain('max-age=')
    expect(request?.headers['x-amz-checksum-crc32']).toBeUndefined()
  })

  it('checks whether an object exists', async () => {
    await expect(mediaExists(destination(), 'photos/cat.png')).resolves.toBe(true)
    expect(received[0]?.method).toBe('HEAD')
    expect(requestPath(0)).toBe('/site-media/images/photos/cat.png')

    await expect(mediaExists(destination(), 'photos/gone.png')).resolves.toBe(false)
  })

  it('deletes an object', async () => {
    await deleteMedia(destination(), 'photos/cat.png')
    expect(received[0]?.method).toBe('DELETE')
    expect(requestPath(0)).toBe('/site-media/images/photos/cat.png')
  })
})
