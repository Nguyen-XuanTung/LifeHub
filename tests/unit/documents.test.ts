import { describe, expect, it } from 'vitest';
import {
  DOCUMENT_TYPE_META,
  buildCollectionBreadcrumb,
  computeCollectionDocumentCounts,
  detectDocumentTypeFromUrl,
  detectKnowledgeVerseResource,
  extractSharedUrlFromParams,
  findDuplicateDocuments,
  getGoogleDriveUploadUrl,
  isGoogleDriveFolderUrl,
  normalizeDocumentUrl,
  suggestDocumentTitleFromUrl,
  wouldCreateCollectionCycle,
} from '../../src/shared/domain/documents';
import { ICON_CATEGORIES, ICON_CATALOG, searchIconCatalog } from '../../src/shared/domain/icons';
import { isValidDocumentUrl } from '../../src/shared/domain/validation';

describe('Document Library Domain Logic', () => {
  it('detects all 12 supported document types from URLs accurately', () => {
    expect(detectDocumentTypeFromUrl('https://drive.google.com/drive/folders/1AbCdEfGh')).toBe('gdrive_folder');
    expect(detectDocumentTypeFromUrl('https://drive.google.com/drive/u/1/folders/1AbCdEfGh?usp=sharing')).toBe('gdrive_folder');
    expect(detectDocumentTypeFromUrl('https://drive.google.com/file/d/1XyZ99/view?usp=sharing')).toBe('gdrive_file');
    expect(detectDocumentTypeFromUrl('https://docs.google.com/document/d/1DocId/edit')).toBe('gdocs');
    expect(detectDocumentTypeFromUrl('https://docs.google.com/spreadsheets/d/1SheetId/edit')).toBe('gsheets');
    expect(detectDocumentTypeFromUrl('https://docs.google.com/presentation/d/1SlideId/edit')).toBe('gslides');
    expect(detectDocumentTypeFromUrl('https://docs.google.com/forms/d/1FormId/viewform')).toBe('gforms');
    expect(detectDocumentTypeFromUrl('https://forms.gle/AbCd1234')).toBe('gforms');
    expect(detectDocumentTypeFromUrl('https://example.com/files/syllabus-2026.pdf')).toBe('pdf');
    expect(detectDocumentTypeFromUrl('https://onedrive.live.com/redir?resid=123')).toBe('onedrive');
    expect(detectDocumentTypeFromUrl('https://company.sharepoint.com/sites/eng/Shared.aspx')).toBe('onedrive');
    expect(detectDocumentTypeFromUrl('https://www.dropbox.com/s/abc/notes.zip?dl=0')).toBe('dropbox');
    expect(detectDocumentTypeFromUrl('https://www.notion.so/my-study-space-12345')).toBe('notion');
    expect(detectDocumentTypeFromUrl('https://github.com/Nguyen-XuanTung/LifeHub')).toBe('github');
    expect(detectDocumentTypeFromUrl('https://developer.mozilla.org/en-US/docs/Web/API')).toBe('link');
  });

  it('rejects dangerous and malformed URLs cleanly', () => {
    expect(isValidDocumentUrl('https://drive.google.com/drive/folders/abc')).toBe(true);
    expect(isValidDocumentUrl('http://localhost:8787/test.pdf')).toBe(true);
    expect(isValidDocumentUrl('javascript:alert(1)')).toBe(false);
    expect(isValidDocumentUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isValidDocumentUrl('file:///C:/Users/secret.txt')).toBe(false);
    expect(isValidDocumentUrl('vbscript:msgbox(1)')).toBe(false);
    expect(isValidDocumentUrl('https://user:pass@example.com/doc')).toBe(false);
    expect(isValidDocumentUrl('not a url')).toBe(false);
  });

  it('normalizes duplicate URLs without merging distinct URLs that share a title', () => {
    const a = normalizeDocumentUrl('https://drive.google.com/drive/u/0/folders/1AbC_xyz/?usp=sharing');
    const b = normalizeDocumentUrl('https://drive.google.com/drive/folders/1AbC_xyz?utm_source=copy');
    const c = normalizeDocumentUrl('https://drive.google.com/drive/folders/1AbC_other');
    expect(a).toBe(b);
    expect(a).not.toBe(c);

    const existing = [
      { id: 'd1', title: 'Đề thi', url: 'https://drive.google.com/drive/folders/1AbC_xyz', normalizedUrl: a, deletedAt: null },
      { id: 'd2', title: 'Đề thi', url: 'https://drive.google.com/drive/folders/1AbC_other', normalizedUrl: c, deletedAt: null },
      { id: 'd3', title: 'Đề thi đã xóa', url: 'https://example.com/a.pdf', normalizedUrl: normalizeDocumentUrl('https://example.com/a.pdf'), deletedAt: '2026-12-01T00:00:00Z' },
    ];

    expect(findDuplicateDocuments(existing, 'https://drive.google.com/drive/u/1/folders/1AbC_xyz?usp=drive_link')).toHaveLength(1);
    expect(findDuplicateDocuments(existing, 'https://drive.google.com/drive/folders/1BrandNew')).toHaveLength(0);
    // Deleted documents in Trash do not block adding a fresh link
    expect(findDuplicateDocuments(existing, 'https://example.com/a.pdf')).toHaveLength(0);
  });

  it('prevents cycles in nested collections and computes breadcrumbs & document counts accurately', () => {
    const cols = [
      { id: 'c1', parentId: null, name: 'Đại học', deletedAt: null },
      { id: 'c2', parentId: 'c1', name: 'Kiến trúc phần mềm', deletedAt: null },
      { id: 'c3', parentId: 'c2', name: 'Đề thi', deletedAt: null },
      { id: 'c4', parentId: null, name: 'IELTS', deletedAt: null },
    ];

    expect(wouldCreateCollectionCycle(cols, 'c1', 'c1')).toBe(true);
    expect(wouldCreateCollectionCycle(cols, 'c1', 'c3')).toBe(true);
    expect(wouldCreateCollectionCycle(cols, 'c2', 'c3')).toBe(true);
    expect(wouldCreateCollectionCycle(cols, 'c3', 'c4')).toBe(false);
    expect(wouldCreateCollectionCycle(cols, 'c3', null)).toBe(false);

    expect(buildCollectionBreadcrumb(cols, 'c3').map((x) => x.name)).toEqual([
      'Đại học',
      'Kiến trúc phần mềm',
      'Đề thi',
    ]);

    const docs = [
      { collectionId: 'c1', deletedAt: null, isArchived: false },
      { collectionId: 'c3', deletedAt: null, isArchived: false },
      { collectionId: 'c3', deletedAt: null, isArchived: true }, // archived excluded
      { collectionId: 'c2', deletedAt: '2026-12-01T00:00:00Z', isArchived: false }, // trashed excluded
      { collectionId: 'c4', deletedAt: null, isArchived: false },
    ];

    const counts = computeCollectionDocumentCounts(cols, docs);
    expect(counts.get('c1')).toEqual({ direct: 1, total: 2 });
    expect(counts.get('c2')).toEqual({ direct: 0, total: 1 });
    expect(counts.get('c3')).toEqual({ direct: 1, total: 1 });
    expect(counts.get('c4')).toEqual({ direct: 1, total: 1 });
  });

  it('provides Drive folder helpers, deterministic title hints without fake metadata, and share target parsing', () => {
    const driveUrl = 'https://drive.google.com/drive/folders/1MyFolder123';
    expect(isGoogleDriveFolderUrl(driveUrl)).toBe(true);
    expect(getGoogleDriveUploadUrl({ docType: 'gdrive_folder', url: driveUrl })).toBe(driveUrl);
    expect(getGoogleDriveUploadUrl({ docType: 'pdf', url: 'https://example.com/a.pdf' })).toBeNull();
    // Never fabricates a title for opaque Drive folder IDs
    expect(suggestDocumentTitleFromUrl(driveUrl)).toBeNull();
    // Deterministic filename only when present in URL
    expect(suggestDocumentTitleFromUrl('https://example.com/architecture-notes_v2.pdf')).toBe('architecture notes v2');
    expect(suggestDocumentTitleFromUrl('https://github.com/Nguyen-XuanTung/LifeHub')).toBe('Nguyen-XuanTung/LifeHub');

    const shared = extractSharedUrlFromParams({
      title: 'Tài liệu hệ phân tán',
      text: 'Xem file này nhé https://drive.google.com/file/d/123abc/view',
    });
    expect(shared.url).toBe('https://drive.google.com/file/d/123abc/view');
    expect(shared.title).toBe('Tài liệu hệ phân tán');

    const unsafeShared = extractSharedUrlFromParams({
      url: 'javascript:alert(1)',
      title: 'Bad',
    });
    expect(unsafeShared.url).toBeNull();
  });

  it('covers all 12 Vietnamese icon categories and every DOCUMENT_TYPE_META default icon exists in catalog', () => {
    expect(ICON_CATEGORIES).toHaveLength(12);
    const catalogNames = new Set(ICON_CATALOG.map((i) => i.name));
    for (const meta of Object.values(DOCUMENT_TYPE_META)) {
      expect(catalogNames.has(meta.defaultIcon)).toBe(true);
    }
    expect(searchIconCatalog('drive').some((i) => i.name === 'FolderOpen')).toBe(true);
    expect(searchIconCatalog('', 'audio').length).toBeGreaterThan(0);
    expect(searchIconCatalog('knowledgeverse').some((i) => i.name === 'Orbit')).toBe(true);
  });

  it('detects KnowledgeVerse deep links and preserves query params + hash fragments in normalizeDocumentUrl', () => {
    const lesson = detectKnowledgeVerseResource('https://knowledgeverse.hanpath.workers.dev/lesson/les-02-01');
    expect(lesson).toMatchObject({
      resourceLabel: 'Bài học KnowledgeVerse',
      suggestedTitle: 'Bài học les-02-01',
      suggestedIcon: 'BookOpen',
      suggestedColor: '#1D4ED8',
    });

    const lab = detectKnowledgeVerseResource('https://knowledgeverse.hanpath.workers.dev/labs/sim-09');
    expect(lab?.suggestedTitle).toBe('Mô phỏng sim-09');

    const map = detectKnowledgeVerseResource('https://knowledgeverse.hanpath.workers.dev/maps?id=map-17');
    expect(map?.suggestedTitle).toBe('Bản đồ map-17');

    expect(
      normalizeDocumentUrl('https://knowledgeverse.hanpath.workers.dev/maps?id=map-17&utm_source=test'),
    ).toBe('https://knowledgeverse.hanpath.workers.dev/maps?id=map-17');

    expect(
      normalizeDocumentUrl('https://knowledgeverse.hanpath.workers.dev/lesson/les-02-01#sec-2'),
    ).toBe('https://knowledgeverse.hanpath.workers.dev/lesson/les-02-01#sec-2');

    expect(suggestDocumentTitleFromUrl('https://knowledgeverse.hanpath.workers.dev/videos')).toBe(
      'Thư viện video KnowledgeVerse',
    );
  });
});
