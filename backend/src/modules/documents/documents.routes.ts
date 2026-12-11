import crypto from 'crypto';
import { Router } from 'express';
import multer from 'multer';
import { ERROR_CODES } from '@enterprisex/shared';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { authenticate, requireRoles } from '../../middleware/auth';
import { UserRole } from '@prisma/client';
import { AppError, sendSuccess } from '../../utils/errors';
import {
  createSignedDownloadUrl,
  deleteFromSupabaseStorage,
  uploadToSupabaseStorage,
} from '../../integrations/supabaseStorage';

export const documentsRouter = Router();
documentsRouter.use(authenticate);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const ALLOWED_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'text/csv',
  'text/plain',
]);

const BUCKET_MAX_BYTES: Record<string, number> = {
  [env.SUPABASE_PRODUCT_BUCKET]: 5 * 1024 * 1024,
  [env.SUPABASE_ORGANIZATION_BUCKET]: 2 * 1024 * 1024,
  [env.SUPABASE_AVATAR_BUCKET]: 2 * 1024 * 1024,
  [env.SUPABASE_DOCUMENT_BUCKET]: 10 * 1024 * 1024,
  [env.SUPABASE_REPORT_BUCKET]: 10 * 1024 * 1024,
  [env.SUPABASE_AI_BUCKET]: 10 * 1024 * 1024,
};

documentsRouter.post('/upload', upload.single('file'), async (req, res, next) => {
  try {
    const file = req.file;
    if (!file) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'File is required.');
    }
    if (!ALLOWED_MIMES.has(file.mimetype)) {
      throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, `Unsupported file type: ${file.mimetype}`);
    }

    const bucket = String(req.body.bucket || env.SUPABASE_DOCUMENT_BUCKET);
    if (bucket === env.SUPABASE_PRODUCT_BUCKET && req.auth!.role !== UserRole.ERP_ADMIN) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Only ERP Administrators can upload product images.');
    }
    const maxBytes = BUCKET_MAX_BYTES[bucket];
    if (!maxBytes) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid storage bucket.');
    }
    if (file.size > maxBytes) {
      throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, `File exceeds maximum allowed size for ${bucket}.`);
    }

    const entityType = String(req.body.entityType || 'GENERAL');
    const entityId = String(req.body.entityId || req.auth!.organizationId);
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    const objectKey = `${req.auth!.organizationId}/${entityType.toLowerCase()}/${Date.now()}-${safeName}`;
    const checksum = crypto.createHash('sha256').update(file.buffer).digest('hex');

    await uploadToSupabaseStorage({
      bucket,
      objectKey,
      buffer: file.buffer,
      contentType: file.mimetype,
    });

    const doc = await prisma.document.create({
      data: {
        organizationId: req.auth!.organizationId,
        entityType,
        entityId,
        bucketName: bucket,
        storageObjectKey: objectKey,
        originalFilename: file.originalname,
        mimeType: file.mimetype,
        fileSizeBytes: file.size,
        uploadedByUserId: req.auth!.userId,
        checksum,
      },
    });

    const signedUrl = await createSignedDownloadUrl({ bucket, objectKey, expiresInSeconds: 300 });
    return sendSuccess(res, { document: doc, signedUrl }, 'Document uploaded successfully.', 201);
  } catch (err) {
    next(err);
  }
});

documentsRouter.get('/:id/signed-url', async (req, res, next) => {
  try {
    const doc = await prisma.document.findFirst({
      where: {
        id: String(req.params.id),
        organizationId: req.auth!.organizationId,
        deletedAt: null,
      },
    });
    if (!doc) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Document not found.');
    const signedUrl = await createSignedDownloadUrl({
      bucket: doc.bucketName,
      objectKey: doc.storageObjectKey,
      expiresInSeconds: 300,
    });
    return sendSuccess(res, { signedUrl, expiresInSeconds: 300 });
  } catch (err) {
    next(err);
  }
});

documentsRouter.delete('/:id', async (req, res, next) => {
  try {
    const doc = await prisma.document.findFirst({
      where: {
        id: String(req.params.id),
        organizationId: req.auth!.organizationId,
        deletedAt: null,
      },
    });
    if (!doc) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Document not found.');
    if (doc.bucketName === env.SUPABASE_PRODUCT_BUCKET && req.auth!.role !== UserRole.ERP_ADMIN) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Only ERP Administrators can delete product images.');
    }

    const [productReferences, variantReferences] = await Promise.all([
      prisma.product.count({ where: { organizationId: doc.organizationId, imageDocumentId: doc.id } }),
      prisma.productVariant.count({ where: { organizationId: doc.organizationId, imageDocumentId: doc.id } }),
    ]);
    if (productReferences + variantReferences > 0) {
      throw new AppError(409, ERROR_CODES.RECORD_IN_USE, 'This image is still assigned to a product.');
    }

    await deleteFromSupabaseStorage({ bucket: doc.bucketName, objectKey: doc.storageObjectKey });
    await prisma.document.update({
      where: { id: doc.id },
      data: { deletedAt: new Date() },
    });
    return sendSuccess(res, null, 'Document deleted.');
  } catch (err) {
    next(err);
  }
});
