import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildActivityPhotoUrl,
  collectSavedActivityStoragePaths,
  extractActivityStoragePath,
  getActivityPhotoContentType,
  isStoragePathOwnedByOrg,
  isValidActivityStoragePath,
  resolveActivityPhotoUrl,
  selectDeletableActivityPhotoPaths,
} from '../activity-media.ts';
import { deleteActivityPhotos } from '../image-compress.ts';
import type { SupabaseClient } from '@supabase/supabase-js';

describe('activity-media helpers', () => {
  const validPath = '11111111-1111-4111-8111-111111111111/2026-11-19/1795092000000-ab12cd.webp';

  it('validates canonical org/date/filename storage paths and rejects traversal', () => {
    assert.equal(isValidActivityStoragePath(validPath), true);
    assert.equal(isValidActivityStoragePath('22222222-2222-4222-8222-222222222222/2026-11-19/photo_1.JPG'), true);
    assert.equal(isValidActivityStoragePath('../secret/2026-11-19/file.webp'), false);
    assert.equal(
      isValidActivityStoragePath('11111111-1111-4111-8111-111111111111/../other/file.webp'),
      false,
    );
    assert.equal(
      isValidActivityStoragePath('11111111-1111-4111-8111-111111111111/2026-11-19/file.svg'),
      false,
    );
  });

  it('extracts storage paths from proxy URLs, legacy Supabase URLs, and raw paths', () => {
    const proxyUrl = buildActivityPhotoUrl(validPath);
    assert.equal(proxyUrl, `/api/activities/photo?path=${encodeURIComponent(validPath)}`);
    assert.equal(extractActivityStoragePath(proxyUrl), validPath);

    const legacyPublic = `https://example.supabase.co/storage/v1/object/public/activity-media/${validPath}`;
    assert.equal(extractActivityStoragePath(legacyPublic), validPath);

    const legacySigned = `https://example.supabase.co/storage/v1/object/sign/activity-media/${validPath}?token=abc`;
    assert.equal(extractActivityStoragePath(legacySigned), validPath);

    assert.equal(extractActivityStoragePath(validPath), validPath);
    assert.equal(extractActivityStoragePath('data:image/jpeg;base64,AAAA'), null);
    assert.equal(
      extractActivityStoragePath(
        'https://example.supabase.co/storage/v1/object/public/activity-media/../../etc/passwd',
      ),
      null,
    );
  });

  it('resolves legacy URLs, explicit storage paths, and data URIs safely', () => {
    assert.equal(resolveActivityPhotoUrl('data:image/png;base64,ABC', validPath), 'data:image/png;base64,ABC');
    assert.equal(
      resolveActivityPhotoUrl('https://stale.example/wrong.jpg', validPath),
      `/api/activities/photo?path=${encodeURIComponent(validPath)}`,
    );
    assert.equal(
      resolveActivityPhotoUrl(`https://example.supabase.co/storage/v1/object/public/activity-media/${validPath}`),
      `/api/activities/photo?path=${encodeURIComponent(validPath)}`,
    );
  });

  it('maps extensions to safe image content types', () => {
    assert.equal(getActivityPhotoContentType('a/b/c.webp'), 'image/webp');
    assert.equal(getActivityPhotoContentType('a/b/c.png'), 'image/png');
    assert.equal(getActivityPhotoContentType('a/b/c.jpg'), 'image/jpeg');
  });

  it('enforces organization prefix ownership on storage paths', () => {
    const orgA = '11111111-1111-4111-8111-111111111111';
    const orgB = '22222222-2222-4222-8222-222222222222';
    assert.equal(isStoragePathOwnedByOrg(validPath, orgA), true);
    assert.equal(isStoragePathOwnedByOrg(validPath, orgA.toUpperCase()), true);
    assert.equal(isStoragePathOwnedByOrg(validPath, orgB), false);
    assert.equal(isStoragePathOwnedByOrg('../evil/2026-11-19/file.webp', orgA), false);
    assert.equal(isStoragePathOwnedByOrg(validPath, ''), false);
  });

  it('protects saved activity photo paths and selects only newly uploaded deletable paths', () => {
    const savedDirect = '11111111-1111-4111-8111-111111111111/2026-11-19/saved-direct.webp';
    const savedLegacy = '11111111-1111-4111-8111-111111111111/2026-11-19/saved-legacy.jpg';
    const newlyUploaded = '11111111-1111-4111-8111-111111111111/2026-11-19/new-upload.webp';
    const urlOnlyUploaded = '11111111-1111-4111-8111-111111111111/2026-11-19/url-only.webp';

    const protectedPaths = collectSavedActivityStoragePaths({
      photo_storage_paths: [savedDirect],
      photo_urls: [
        buildActivityPhotoUrl(savedDirect),
        `https://example.supabase.co/storage/v1/object/public/activity-media/${savedLegacy}`,
        'data:image/jpeg;base64,AAAA',
      ],
    });

    assert.equal(protectedPaths.has(savedDirect), true);
    assert.equal(protectedPaths.has(savedLegacy), true);
    assert.equal(protectedPaths.size, 2);

    const deletable = selectDeletableActivityPhotoPaths(
      [
        { url: buildActivityPhotoUrl(savedDirect), storagePath: savedDirect },
        { url: buildActivityPhotoUrl(savedLegacy), storagePath: null },
        { url: buildActivityPhotoUrl(newlyUploaded), storagePath: newlyUploaded },
        { url: buildActivityPhotoUrl(newlyUploaded), storagePath: newlyUploaded }, // duplicate
        { url: buildActivityPhotoUrl(urlOnlyUploaded), storagePath: null },
        { url: 'offline-blob://blob-1', storagePath: null },
        { url: 'data:image/webp;base64,BBBB', storagePath: null },
      ],
      protectedPaths,
    );

    assert.deepEqual(deletable, [newlyUploaded, urlOnlyUploaded]);
  });

  it('deleteActivityPhotos validates paths, removes from activity-media bucket, and never throws', async () => {
    const removedCalls: string[][] = [];
    const okClient = {
      storage: {
        from: (bucket: string) => {
          assert.equal(bucket, 'activity-media');
          return {
            remove: async (paths: string[]) => {
              removedCalls.push(paths);
              return { error: null };
            },
          };
        },
      },
    } as unknown as SupabaseClient;

    const emptyRes = await deleteActivityPhotos(okClient, ['../evil.webp', '']);
    assert.deepEqual(emptyRes, { removed: [] });
    assert.equal(removedCalls.length, 0);

    const okRes = await deleteActivityPhotos(okClient, [validPath, validPath, '../bad.webp']);
    assert.deepEqual(okRes, { removed: [validPath] });
    assert.deepEqual(removedCalls, [[validPath]]);

    const errClient = {
      storage: {
        from: () => ({
          remove: async () => ({ error: { message: 'Storage denied' } }),
        }),
      },
    } as unknown as SupabaseClient;
    const errRes = await deleteActivityPhotos(errClient, [validPath]);
    assert.deepEqual(errRes, { removed: [], error: 'Storage denied' });
  });
});
