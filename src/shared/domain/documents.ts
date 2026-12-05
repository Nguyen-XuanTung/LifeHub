import type { DocumentCollection, DocumentItem, DocumentType } from './types';

export interface DocumentTypeMeta {
  type: DocumentType;
  label: string;
  shortLabel: string;
  defaultIcon: string;
  defaultColor: string;
  providerLabel: string;
}

export const DOCUMENT_TYPE_META: Record<DocumentType, DocumentTypeMeta> = {
  gdrive_folder: {
    type: 'gdrive_folder',
    label: 'Thư mục Google Drive',
    shortLabel: 'Drive Folder',
    defaultIcon: 'FolderOpen',
    defaultColor: '#2B6E4F',
    providerLabel: 'Google Drive',
  },
  gdrive_file: {
    type: 'gdrive_file',
    label: 'Tệp Google Drive',
    shortLabel: 'Drive File',
    defaultIcon: 'HardDrive',
    defaultColor: '#1E648C',
    providerLabel: 'Google Drive',
  },
  gdocs: {
    type: 'gdocs',
    label: 'Google Docs',
    shortLabel: 'Docs',
    defaultIcon: 'FileText',
    defaultColor: '#2563EB',
    providerLabel: 'Google Docs',
  },
  gsheets: {
    type: 'gsheets',
    label: 'Google Sheets',
    shortLabel: 'Sheets',
    defaultIcon: 'Table',
    defaultColor: '#1F7A4D',
    providerLabel: 'Google Sheets',
  },
  gslides: {
    type: 'gslides',
    label: 'Google Slides',
    shortLabel: 'Slides',
    defaultIcon: 'Presentation',
    defaultColor: '#B45309',
    providerLabel: 'Google Slides',
  },
  gforms: {
    type: 'gforms',
    label: 'Google Forms',
    shortLabel: 'Forms',
    defaultIcon: 'ClipboardList',
    defaultColor: '#6D28D9',
    providerLabel: 'Google Forms',
  },
  pdf: {
    type: 'pdf',
    label: 'Tài liệu PDF',
    shortLabel: 'PDF',
    defaultIcon: 'FileSpreadsheet',
    defaultColor: '#B43C32',
    providerLabel: 'PDF',
  },
  onedrive: {
    type: 'onedrive',
    label: 'Microsoft OneDrive',
    shortLabel: 'OneDrive',
    defaultIcon: 'Cloud',
    defaultColor: '#1D4ED8',
    providerLabel: 'OneDrive',
  },
  dropbox: {
    type: 'dropbox',
    label: 'Dropbox',
    shortLabel: 'Dropbox',
    defaultIcon: 'Archive',
    defaultColor: '#0369A1',
    providerLabel: 'Dropbox',
  },
  notion: {
    type: 'notion',
    label: 'Trang Notion',
    shortLabel: 'Notion',
    defaultIcon: 'NotebookPen',
    defaultColor: '#374151',
    providerLabel: 'Notion',
  },
  github: {
    type: 'github',
    label: 'Tài nguyên GitHub',
    shortLabel: 'GitHub',
    defaultIcon: 'Code2',
    defaultColor: '#1F2937',
    providerLabel: 'GitHub',
  },
  link: {
    type: 'link',
    label: 'Liên kết tài liệu',
    shortLabel: 'Liên kết',
    defaultIcon: 'Link2',
    defaultColor: '#315C49',
    providerLabel: 'Web Link',
  },
};

const SAFE_SCHEMES = new Set(['http:', 'https:']);

export interface KnowledgeVerseResourceMeta {
  resourceLabel: string;
  suggestedTitle: string;
  suggestedIcon: string;
  suggestedColor: string;
  suggestedTags: string[];
}

export function detectKnowledgeVerseResource(rawUrl: string): KnowledgeVerseResourceMeta | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  const proto = parsed.protocol.toLowerCase();
  if (!SAFE_SCHEMES.has(proto)) return null;
  if (parsed.hostname.toLowerCase() !== 'knowledgeverse.hanpath.workers.dev') return null;

  const segments = parsed.pathname.split('/').filter(Boolean);
  const first = segments[0]?.toLowerCase() ?? '';
  const second = segments[1] ?? '';

  if (first === 'lesson' && second) {
    return {
      resourceLabel: 'Bài học KnowledgeVerse',
      suggestedTitle: `Bài học ${second}`,
      suggestedIcon: 'BookOpen',
      suggestedColor: '#1D4ED8',
      suggestedTags: ['knowledgeverse', 'bai-hoc'],
    };
  }
  if (first === 'labs') {
    return {
      resourceLabel: second ? 'Mô phỏng KnowledgeVerse' : 'Phòng thí nghiệm KnowledgeVerse',
      suggestedTitle: second ? `Mô phỏng ${second}` : 'Phòng thí nghiệm KnowledgeVerse',
      suggestedIcon: 'FlaskConical',
      suggestedColor: '#1D4ED8',
      suggestedTags: ['knowledgeverse', 'mo-phong'],
    };
  }
  if (first === 'videos') {
    return {
      resourceLabel: 'Video giáo dục KnowledgeVerse',
      suggestedTitle: 'Thư viện video KnowledgeVerse',
      suggestedIcon: 'Video',
      suggestedColor: '#1D4ED8',
      suggestedTags: ['knowledgeverse', 'video'],
    };
  }
  if (first === 'timelines') {
    return {
      resourceLabel: 'Dòng thời gian KnowledgeVerse',
      suggestedTitle: 'Dòng thời gian lịch sử KnowledgeVerse',
      suggestedIcon: 'Compass',
      suggestedColor: '#1D4ED8',
      suggestedTags: ['knowledgeverse', 'dong-thoi-gian'],
    };
  }
  if (first === 'maps') {
    const mapId = parsed.searchParams.get('id');
    return {
      resourceLabel: 'Bản đồ chuyên đề KnowledgeVerse',
      suggestedTitle: mapId ? `Bản đồ ${mapId}` : 'Bản đồ thế giới KnowledgeVerse',
      suggestedIcon: 'Globe',
      suggestedColor: '#1D4ED8',
      suggestedTags: ['knowledgeverse', 'ban-do'],
    };
  }
  if (first === 'paths') {
    return {
      resourceLabel: 'Lộ trình khám phá KnowledgeVerse',
      suggestedTitle: 'Lộ trình khám phá KnowledgeVerse',
      suggestedIcon: 'Target',
      suggestedColor: '#1D4ED8',
      suggestedTags: ['knowledgeverse', 'lo-trinh'],
    };
  }
  if (first === 'graph') {
    return {
      resourceLabel: 'Bản đồ tri thức KnowledgeVerse',
      suggestedTitle: 'Bản đồ tri thức KnowledgeVerse',
      suggestedIcon: 'Network',
      suggestedColor: '#1D4ED8',
      suggestedTags: ['knowledgeverse', 'ban-do-tri-thuc'],
    };
  }
  if (first === 'domain' && second) {
    return {
      resourceLabel: 'Lĩnh vực KnowledgeVerse',
      suggestedTitle: `Lĩnh vực ${second}`,
      suggestedIcon: 'Orbit',
      suggestedColor: '#1D4ED8',
      suggestedTags: ['knowledgeverse', 'linh-vuc'],
    };
  }
  if (first === 'myths') {
    return {
      resourceLabel: 'Hiểu lầm và sự thật KnowledgeVerse',
      suggestedTitle: 'Hiểu lầm và sự thật (KnowledgeVerse)',
      suggestedIcon: 'Lightbulb',
      suggestedColor: '#1D4ED8',
      suggestedTags: ['knowledgeverse', 'kham-pha'],
    };
  }
  if (first === 'questions') {
    return {
      resourceLabel: 'Những câu hỏi lớn KnowledgeVerse',
      suggestedTitle: 'Những câu hỏi lớn (KnowledgeVerse)',
      suggestedIcon: 'Sparkles',
      suggestedColor: '#1D4ED8',
      suggestedTags: ['knowledgeverse', 'cau-hoi-lon'],
    };
  }

  return {
    resourceLabel: 'Tài nguyên KnowledgeVerse',
    suggestedTitle: 'KnowledgeVerse',
    suggestedIcon: 'Orbit',
    suggestedColor: '#1D4ED8',
    suggestedTags: ['knowledgeverse'],
  };
}

export function detectDocumentTypeFromUrl(rawUrl: string): DocumentType {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return 'link';
  }
  if (!SAFE_SCHEMES.has(parsed.protocol.toLowerCase())) {
    return 'link';
  }

  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname.toLowerCase();

  if (host === 'forms.gle') {
    return 'gforms';
  }

  if (host === 'docs.google.com') {
    if (path.startsWith('/document/') || path.includes('/document/')) return 'gdocs';
    if (path.startsWith('/spreadsheets/') || path.includes('/spreadsheets/')) return 'gsheets';
    if (path.startsWith('/presentation/') || path.includes('/presentation/')) return 'gslides';
    if (path.startsWith('/forms/') || path.includes('/forms/')) return 'gforms';
    return 'gdrive_file';
  }

  if (host === 'drive.google.com') {
    if (
      /^\/drive\/(?:u\/\d+\/)?folders\//.test(path) ||
      path.startsWith('/folderview') ||
      parsed.searchParams.has('folderview')
    ) {
      return 'gdrive_folder';
    }
    return 'gdrive_file';
  }

  if (
    host === 'onedrive.live.com' ||
    host === '1drv.ms' ||
    host.endsWith('.sharepoint.com') ||
    host.endsWith('.onedrive.live.com')
  ) {
    return 'onedrive';
  }

  if (host === 'dropbox.com' || host.endsWith('.dropbox.com') || host === 'db.tt') {
    return 'dropbox';
  }

  if (host === 'notion.so' || host === 'www.notion.so' || host === 'notion.site' || host.endsWith('.notion.site')) {
    return 'notion';
  }

  if (path.endsWith('.pdf') || parsed.searchParams.get('format')?.toLowerCase() === 'pdf') {
    return 'pdf';
  }

  if (host === 'github.com' || host === 'gist.github.com' || host === 'raw.githubusercontent.com') {
    return 'github';
  }

  return 'link';
}

const TRACKING_QUERY_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'fbclid',
  'gclid',
  'usp',
  'ouid',
  'authuser',
]);

/**
 * Produces a deterministic canonical URL for duplicate warning without merging unrelated links.
 */
export function normalizeDocumentUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return trimmed.toLowerCase();
  }

  const protocol = parsed.protocol.toLowerCase();
  const host = parsed.hostname.toLowerCase();
  const port =
    (protocol === 'https:' && parsed.port === '443') ||
    (protocol === 'http:' && parsed.port === '80')
      ? ''
      : parsed.port;

  let pathname = parsed.pathname;

  if (host === 'drive.google.com') {
    const folderMatch = /^\/drive\/(?:u\/\d+\/)?folders\/([a-zA-Z0-9_-]+)/.exec(pathname);
    if (folderMatch) {
      pathname = `/drive/folders/${folderMatch[1]}`;
    } else {
      const fileMatch = /^\/file\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/.exec(pathname);
      if (fileMatch) {
        pathname = `/file/d/${fileMatch[1]}`;
      }
    }
  } else if (host === 'docs.google.com') {
    const docMatch = /^\/(document|spreadsheets|presentation|forms)\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/.exec(
      pathname,
    );
    if (docMatch) {
      pathname = `/${docMatch[1]}/d/${docMatch[2]}`;
    }
  }

  if (pathname.length > 1 && pathname.endsWith('/')) {
    pathname = pathname.slice(0, -1);
  }

  const keptParams: Array<[string, string]> = [];
  for (const [k, v] of parsed.searchParams.entries()) {
    const lowerKey = k.toLowerCase();
    if (TRACKING_QUERY_PARAMS.has(lowerKey)) continue;
    keptParams.push([k, v]);
  }
  keptParams.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));

  const search = keptParams.length > 0 ? `?${new URLSearchParams(keptParams).toString()}` : '';
  const hash = parsed.hash && parsed.hash.length > 1 ? parsed.hash : '';
  const hostWithPort = port ? `${host}:${port}` : host;
  return `${protocol}//${hostWithPort}${pathname}${search}${hash}`;
}

export function isGoogleDriveFolderUrl(rawUrl: string): boolean {
  return detectDocumentTypeFromUrl(rawUrl) === 'gdrive_folder';
}

export function getGoogleDriveUploadUrl(doc: Pick<DocumentItem, 'docType' | 'url'>): string | null {
  if (doc.docType !== 'gdrive_folder' && !isGoogleDriveFolderUrl(doc.url)) {
    return null;
  }
  return doc.url;
}

/**
 * Deterministic title hint only when the URL carries an explicit readable resource name.
 * Never fabricates titles for opaque IDs like Google Drive folders or Docs links.
 */
export function suggestDocumentTitleFromUrl(rawUrl: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }

  const kvMeta = detectKnowledgeVerseResource(rawUrl);
  if (kvMeta) {
    return kvMeta.suggestedTitle;
  }

  const host = parsed.hostname.toLowerCase();
  const segments = parsed.pathname.split('/').filter(Boolean);

  if (host === 'github.com' && segments.length >= 2) {
    const owner = segments[0];
    const repo = segments[1];
    if (owner && repo) {
      return `${owner}/${repo}`;
    }
  }

  const last = segments[segments.length - 1];
  if (last && /\.pdf$/i.test(last)) {
    try {
      return decodeURIComponent(last).replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ').trim() || null;
    } catch {
      return null;
    }
  }

  return null;
}

export function wouldCreateCollectionCycle(
  collections: Pick<DocumentCollection, 'id' | 'parentId'>[],
  movingId: string,
  newParentId: string | null,
): boolean {
  if (!newParentId) return false;
  if (movingId === newParentId) return true;

  const parentMap = new Map<string, string | null>();
  for (const col of collections) {
    parentMap.set(col.id, col.parentId);
  }

  let cursor: string | null | undefined = newParentId;
  const visited = new Set<string>([movingId]);
  while (cursor) {
    if (visited.has(cursor)) return true;
    visited.add(cursor);
    cursor = parentMap.get(cursor);
  }
  return false;
}

export function getCollectionDescendantIds(
  collections: Pick<DocumentCollection, 'id' | 'parentId' | 'deletedAt'>[],
  rootId: string,
): Set<string> {
  const result = new Set<string>([rootId]);
  const active = collections.filter((c) => !c.deletedAt);
  let added = true;
  while (added) {
    added = false;
    for (const c of active) {
      if (c.parentId && result.has(c.parentId) && !result.has(c.id)) {
        result.add(c.id);
        added = true;
      }
    }
  }
  return result;
}

export function buildCollectionBreadcrumb(
  collections: Pick<DocumentCollection, 'id' | 'parentId' | 'name' | 'deletedAt'>[],
  collectionId: string | null,
): Array<{ id: string; name: string }> {
  if (!collectionId) return [];
  const map = new Map(collections.filter((c) => !c.deletedAt).map((c) => [c.id, c]));
  const chain: Array<{ id: string; name: string }> = [];
  const seen = new Set<string>();
  let currentId: string | null = collectionId;
  while (currentId && !seen.has(currentId)) {
    seen.add(currentId);
    const col = map.get(currentId);
    if (!col) break;
    chain.unshift({ id: col.id, name: col.name });
    currentId = col.parentId;
  }
  return chain;
}

export function computeCollectionDocumentCounts(
  collections: Pick<DocumentCollection, 'id' | 'parentId' | 'deletedAt'>[],
  documents: Pick<DocumentItem, 'collectionId' | 'deletedAt' | 'isArchived'>[],
): Map<string, { direct: number; total: number }> {
  const activeCollections = collections.filter((c) => !c.deletedAt);
  const counts = new Map<string, { direct: number; total: number }>();
  for (const col of activeCollections) {
    counts.set(col.id, { direct: 0, total: 0 });
  }

  for (const doc of documents) {
    if (doc.deletedAt || doc.isArchived || !doc.collectionId) continue;
    const entry = counts.get(doc.collectionId);
    if (entry) {
      entry.direct += 1;
    }
  }

  for (const col of activeCollections) {
    const descendants = getCollectionDescendantIds(activeCollections, col.id);
    let total = 0;
    for (const descId of descendants) {
      total += counts.get(descId)?.direct ?? 0;
    }
    const entry = counts.get(col.id);
    if (entry) {
      entry.total = total;
    }
  }

  return counts;
}

export function findDuplicateDocuments(
  documents: Pick<DocumentItem, 'id' | 'title' | 'url' | 'normalizedUrl' | 'deletedAt'>[],
  candidateUrl: string,
  excludeDocumentId?: string,
): Array<Pick<DocumentItem, 'id' | 'title' | 'url' | 'normalizedUrl' | 'deletedAt'>> {
  const targetNorm = normalizeDocumentUrl(candidateUrl);
  if (!targetNorm) return [];
  return documents.filter(
    (doc) =>
      !doc.deletedAt &&
      doc.id !== excludeDocumentId &&
      doc.normalizedUrl === targetNorm,
  );
}

export function extractSharedUrlFromParams(params: {
  url?: string | null;
  text?: string | null;
  title?: string | null;
}): { url: string | null; title: string | null } {
  const candidates = [params.url ?? '', params.text ?? ''];
  let extractedUrl: string | null = null;

  for (const raw of candidates) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const match = /https?:\/\/[^\s<>"{}|\\^`[\]]+/i.exec(trimmed);
    const candidate = match ? match[0] : trimmed;
    try {
      const parsed = new URL(candidate);
      const proto = parsed.protocol.toLowerCase();
      if ((proto === 'https:' || proto === 'http:') && !parsed.username && !parsed.password) {
        extractedUrl = parsed.toString();
        break;
      }
    } catch {
      // Ignore invalid candidates
    }
  }

  const titleTrimmed = params.title?.trim() ?? '';
  return {
    url: extractedUrl,
    title: titleTrimmed ? titleTrimmed.slice(0, 120) : null,
  };
}
