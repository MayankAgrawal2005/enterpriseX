import { env } from '../config/env';
import { AppError } from '../utils/errors';
import { ERROR_CODES } from '@enterprisex/shared';

const ALLOWED_BUCKETS = new Set([
  env.SUPABASE_PRODUCT_BUCKET,
  env.SUPABASE_ORGANIZATION_BUCKET,
  env.SUPABASE_AVATAR_BUCKET,
  env.SUPABASE_DOCUMENT_BUCKET,
  env.SUPABASE_REPORT_BUCKET,
  env.SUPABASE_AI_BUCKET,
]);

export function isSupabaseStorageConfigured(): boolean {
  return Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);
}

export async function uploadToSupabaseStorage(params: {
  bucket: string;
  objectKey: string;
  buffer: Buffer;
  contentType: string;
}): Promise<void> {
  if (!isSupabaseStorageConfigured()) {
    throw new AppError(
      503,
      ERROR_CODES.DEPENDENCY_UNAVAILABLE,
      'Supabase Storage is not configured. Please provide SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.'
    );
  }
  if (!ALLOWED_BUCKETS.has(params.bucket)) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid storage bucket.');
  }

  const url = `${env.SUPABASE_URL.replace(/\/$/, '')}/storage/v1/object/${params.bucket}/${params.objectKey}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      'Content-Type': params.contentType,
      'x-upsert': 'true',
    },
    body: new Uint8Array(params.buffer),
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    throw new AppError(
      503,
      ERROR_CODES.DEPENDENCY_UNAVAILABLE,
      'Failed to upload document to Supabase Storage.'
    );
  }
}

export async function createSignedDownloadUrl(params: {
  bucket: string;
  objectKey: string;
  expiresInSeconds?: number;
}): Promise<string> {
  if (!isSupabaseStorageConfigured()) {
    throw new AppError(
      503,
      ERROR_CODES.DEPENDENCY_UNAVAILABLE,
      'Supabase Storage is not configured.'
    );
  }
  const url = `${env.SUPABASE_URL.replace(/\/$/, '')}/storage/v1/object/sign/${params.bucket}/${params.objectKey}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ expiresIn: params.expiresInSeconds ?? 300 }),
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    throw new AppError(503, ERROR_CODES.DEPENDENCY_UNAVAILABLE, 'Failed to generate signed URL.');
  }
  const body = (await res.json()) as { signedURL?: string };
  return `${env.SUPABASE_URL.replace(/\/$/, '')}/storage/v1${body.signedURL ?? ''}`;
}

export async function deleteFromSupabaseStorage(params: {
  bucket: string;
  objectKey: string;
}): Promise<void> {
  if (!isSupabaseStorageConfigured()) {
    throw new AppError(503, ERROR_CODES.DEPENDENCY_UNAVAILABLE, 'Supabase Storage is not configured.');
  }
  const url = `${env.SUPABASE_URL.replace(/\/$/, '')}/storage/v1/object/${params.bucket}/${params.objectKey}`;
  const res = await fetch(url, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok && res.status !== 404) {
    throw new AppError(503, ERROR_CODES.DEPENDENCY_UNAVAILABLE, 'Failed to delete object from Supabase Storage.');
  }
}

export async function listSupabaseBuckets(): Promise<Array<{ id: string; name: string; public: boolean }>> {
  if (!isSupabaseStorageConfigured()) {
    throw new AppError(503, ERROR_CODES.DEPENDENCY_UNAVAILABLE, 'Supabase Storage is not configured.');
  }
  const url = `${env.SUPABASE_URL.replace(/\/$/, '')}/storage/v1/bucket`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new AppError(503, ERROR_CODES.DEPENDENCY_UNAVAILABLE, 'Failed to list Supabase Storage buckets.');
  }
  return (await res.json()) as Array<{ id: string; name: string; public: boolean }>;
}
