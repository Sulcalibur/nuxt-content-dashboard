import { parse as parseYaml } from 'yaml'
import type {
  GitHubDocument,
  GitHubRepository,
} from './github-repository'
import { findContentReferences } from './links-core'
import type { ResolvedMediaDestination } from './media-config'

export interface ContentDocumentMeta {
  path: string
  title?: string
  description?: string
  date?: string
  draft?: boolean
  image?: string
}

function extension(path: string): string {
  const dot = path.lastIndexOf('.')
  return dot < 0 ? '' : path.slice(dot).toLowerCase()
}

function asText(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed || undefined
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10)
  }
  return undefined
}

export function extractGitHubDocumentMeta(
  path: string,
  source: string,
): ContentDocumentMeta {
  const meta: ContentDocumentMeta = { path }
  let data: Record<string, unknown> | null = null
  try {
    if (extension(path) === '.json') {
      const parsed = JSON.parse(source) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        data = parsed as Record<string, unknown>
      }
    } else if (extension(path) === '.md' || extension(path) === '.mdx') {
      const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(source)
      if (match?.[1]) {
        const parsed = parseYaml(match[1]) as unknown
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          data = parsed as Record<string, unknown>
        }
      }
    }
  } catch {
    return meta
  }
  if (!data) return meta
  meta.title = asText(data.title) ?? asText(data.name)
  meta.description = asText(data.description)
  meta.date = asText(data.date)
  if (typeof data.draft === 'boolean') meta.draft = data.draft
  meta.image = asText(data.image) ?? asText(data.cover)
  return meta
}

async function readAll(repository: GitHubRepository): Promise<GitHubDocument[]> {
  const refs = await repository.listDocuments()
  const documents = await Promise.all(refs.map((ref) => repository.readDocument(ref.path)))
  return documents.filter((document): document is GitHubDocument => document !== null)
}

export async function listGitHubDocumentMetas(
  repository: GitHubRepository,
): Promise<ContentDocumentMeta[]> {
  const documents = await readAll(repository)
  return documents
    .map((document) => extractGitHubDocumentMeta(document.path, document.content))
    .sort((a, b) => a.path.localeCompare(b.path))
}

export interface ContentSearchMatch {
  path: string
  line: number
  text: string
}

export async function searchGitHubDocuments(
  repository: GitHubRepository,
  query: string,
  limit = 200,
): Promise<ContentSearchMatch[]> {
  const needle = query.trim().toLowerCase()
  if (!needle) return []
  const documents = await readAll(repository)
  const matches: ContentSearchMatch[] = []
  for (const document of documents) {
    const lines = document.content.split(/\r?\n/)
    for (let index = 0; index < lines.length && matches.length < limit; index++) {
      const text = lines[index] ?? ''
      if (text.toLowerCase().includes(needle)) {
        matches.push({
          path: document.path,
          line: index + 1,
          text: text.trim().slice(0, 200),
        })
      }
    }
  }
  return matches
}

export async function findGitHubMediaReferences(
  repository: GitHubRepository,
  needles: string[],
): Promise<string[]> {
  const targets = needles.map((item) => item.trim()).filter(Boolean)
  if (!targets.length) return []
  const documents = await readAll(repository)
  return documents
    .filter((document) => targets.some((target) => document.content.includes(target)))
    .map((document) => document.path)
    .sort((a, b) => a.localeCompare(b))
}

export interface GitHubLinkProblem {
  line: number
  kind: 'link' | 'image'
  target: string
  message: string
}

function posixJoin(directory: string, target: string): string {
  const segments = `${directory}/${target}`.split('/')
  const result: string[] = []
  for (const segment of segments) {
    if (!segment || segment === '.') continue
    if (segment === '..') {
      result.pop()
    } else {
      result.push(segment)
    }
  }
  return result.join('/')
}

function documentCandidates(route: string): string[] {
  const clean = route.replace(/^\/+|\/+$/g, '')
  return [
    `${clean}.md`,
    `${clean}.mdx`,
    `${clean}.json`,
    `${clean}.yml`,
    `${clean}.yaml`,
    `${clean}/index.md`,
    `${clean}/index.mdx`,
  ]
}

export async function checkGitHubContentReferences(options: {
  repository: GitHubRepository
  content: string
  path: string
  destinations: ResolvedMediaDestination[]
}): Promise<GitHubLinkProblem[]> {
  const documents = await readAll(options.repository)
  const paths = new Set(documents.map((document) => document.path))
  const directory = options.path.includes('/')
    ? options.path.slice(0, options.path.lastIndexOf('/'))
    : ''
  const problems: GitHubLinkProblem[] = []
  for (const reference of findContentReferences(options.content)) {
    if (reference.kind === 'image') {
      const valid = options.destinations.some(
        (destination) =>
          destination.driver === 's3' &&
          (reference.target.startsWith(`${destination.publicUrl}/`) ||
            reference.target === destination.publicUrl),
      )
      if (!valid) {
        problems.push({
          ...reference,
          message: `image ${reference.target} is not in a configured media destination`,
        })
      }
      continue
    }
    const route = reference.target.startsWith('/')
      ? reference.target
      : posixJoin(directory, reference.target)
    if (route.startsWith('../') || route === '..') continue
    if (!documentCandidates(route).some((candidate) => paths.has(candidate))) {
      problems.push({
        ...reference,
        message: `link ${reference.target} has no document`,
      })
    }
  }
  return problems.sort((a, b) => a.line - b.line)
}

export async function replaceGitHubMediaReferences(
  repository: GitHubRepository,
  fromUrl: string,
  toUrl: string,
  message: (path: string) => string,
): Promise<{ updated: string[]; commit: string | null }> {
  if (!fromUrl || !toUrl || fromUrl === toUrl) return { updated: [], commit: null }
  const documents = await readAll(repository)
  const updated: string[] = []
  let commit: string | null = null
  for (const document of documents) {
    if (!document.content.includes(fromUrl)) continue
    const content = document.content.split(fromUrl).join(toUrl)
    const result = await repository.writeDocument({
      path: document.path,
      content,
      message: message(document.path),
    })
    commit = result.commit
    updated.push(document.path)
  }
  return { updated: updated.sort((a, b) => a.localeCompare(b)), commit }
}
