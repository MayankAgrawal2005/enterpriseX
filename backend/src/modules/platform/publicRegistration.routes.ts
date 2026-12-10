import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { RecordStatus, RegistrationStatus } from '@prisma/client';
import { ERROR_CODES } from '@enterprisex/shared';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { AppError, sendSuccess } from '../../utils/errors';
import { loginRateLimiter } from '../../middleware/rateLimit';
import { isSupabaseStorageConfigured, uploadToSupabaseStorage } from '../../integrations/supabaseStorage';
import { sendPlatformEmail } from '../../integrations/brevo';

export const publicRegistrationRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
});

const ALLOWED_LOGO_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']);

const registerCompanySchema = z
  .object({
    companyName: z.string().min(2, 'Company name is required.').max(120),
    legalName: z.string().max(150).optional().or(z.literal('')),
    industry: z.string().min(2, 'Industry is required.').max(80),
    specifyIndustry: z.string().max(80).optional().or(z.literal('')),
    companyEmail: z.string().email('Valid company email is required.'),
    companyPhone: z.string().min(7, 'Valid company phone number is required.').max(25),
    website: z.string().url('Enter a valid URL (e.g. https://example.com).').optional().or(z.literal('')),
    gstin: z.string().max(20).optional().or(z.literal('')),
    pan: z.string().max(20).optional().or(z.literal('')),
    description: z.string().max(500).optional().or(z.literal('')),
    addressLine1: z.string().min(3, 'Address Line 1 is required.').max(200),
    addressLine2: z.string().max(200).optional().or(z.literal('')),
    city: z.string().min(2, 'City is required.').max(80),
    state: z.string().min(2, 'State is required.').max(80),
    pinCode: z.string().min(4, 'PIN Code is required.').max(15),
    country: z.string().min(2).max(80).default('India'),
    adminFullName: z.string().min(2, 'Administrator full name is required.').max(120),
    adminEmail: z.string().email('Valid administrator email is required.'),
    adminPhone: z.string().min(7, 'Valid administrator phone number is required.').max(25),
    baseCurrency: z.literal('INR').default('INR'),
    timezone: z.string().min(2).default('Asia/Kolkata'),
    financialYearStartMonth: z.coerce.number().int().min(1).max(12).default(4),
    selectedPlanId: z.string().uuid('Please select a valid subscription plan.'),
    acceptedTerms: z.union([z.boolean(), z.literal('true')]).transform((v) => v === true || v === 'true'),
    acceptedPrivacy: z.union([z.boolean(), z.literal('true')]).transform((v) => v === true || v === 'true'),
  })
  .superRefine((data, ctx) => {
    if (data.industry === 'Other' && (!data.specifyIndustry || data.specifyIndustry.trim().length < 2)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['specifyIndustry'],
        message: 'Please specify your industry.',
      });
    }
    if (!data.acceptedTerms) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['acceptedTerms'],
        message: 'You must accept the Terms and Conditions.',
      });
    }
    if (!data.acceptedPrivacy) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['acceptedPrivacy'],
        message: 'You must accept the Privacy Policy.',
      });
    }
  });

publicRegistrationRouter.get('/plans', async (_req, res, next) => {
  try {
    const plans = await prisma.subscriptionPlan.findMany({
      where: { status: RecordStatus.ACTIVE },
      orderBy: { pricePaise: 'asc' },
    });
    return sendSuccess(res, plans);
  } catch (err) {
    next(err);
  }
});

publicRegistrationRouter.post(
  '/register-company',
  loginRateLimiter,
  upload.single('logo'),
  async (req, res, next) => {
    try {
      const parsed = registerCompanySchema.parse(req.body);
      const companyEmail = parsed.companyEmail.trim().toLowerCase();
      const adminEmail = parsed.adminEmail.trim().toLowerCase();
      const resolvedIndustry =
        parsed.industry === 'Other' && parsed.specifyIndustry
          ? parsed.specifyIndustry.trim()
          : parsed.industry.trim();

      if (req.file) {
        if (!ALLOWED_LOGO_TYPES.has(req.file.mimetype)) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Invalid logo file type. Allowed formats: PNG, JPEG, WEBP, SVG.'
          );
        }
      }

      const plan = await prisma.subscriptionPlan.findUnique({
        where: { id: parsed.selectedPlanId },
      });
      if (!plan || plan.status !== RecordStatus.ACTIVE) {
        throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Selected subscription plan is invalid.', {
          selectedPlanId: 'Please choose an active subscription plan.',
        });
      }

      const [existingUser, existingPending] = await Promise.all([
        prisma.user.findUnique({ where: { email: adminEmail } }),
        prisma.companyRegistration.findFirst({
          where: {
            OR: [{ adminEmail }, { companyEmail }],
            status: { in: [RegistrationStatus.PENDING, RegistrationStatus.UNDER_REVIEW] },
          },
        }),
      ]);

      if (existingUser || existingPending) {
        throw new AppError(
          409,
          ERROR_CODES.CONFLICT,
          'A registration request or account with these details already exists or is awaiting review.'
        );
      }

      let logoPath: string | null = null;
      if (req.file && isSupabaseStorageConfigured()) {
        const ext = req.file.mimetype.split('/')[1]?.replace('svg+xml', 'svg') || 'png';
        const objectKey = `registrations/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
        await uploadToSupabaseStorage({
          bucket: env.SUPABASE_ORGANIZATION_BUCKET,
          objectKey,
          buffer: req.file.buffer,
          contentType: req.file.mimetype,
        });
        logoPath = objectKey;
      }

      const registration = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`
          INSERT INTO "PlatformSequence" ("id", "prefix", "lastNumber")
          VALUES (gen_random_uuid(), 'REG', 0)
          ON CONFLICT ("prefix") DO NOTHING
        `;
        const seq = await tx.$queryRaw<Array<{ lastNumber: number }>>`
          UPDATE "PlatformSequence"
          SET "lastNumber" = "lastNumber" + 1
          WHERE "prefix" = 'REG'
          RETURNING "lastNumber"
        `;
        const registrationRef = `REG-${String(seq[0].lastNumber).padStart(4, '0')}`;

        const created = await tx.companyRegistration.create({
          data: {
            registrationRef,
            companyName: parsed.companyName.trim(),
            legalName: parsed.legalName?.trim() || null,
            industry: resolvedIndustry,
            otherIndustry: parsed.industry === 'Other' ? parsed.specifyIndustry?.trim() || null : null,
            companyEmail,
            companyPhone: parsed.companyPhone.trim(),
            website: parsed.website?.trim() || null,
            gstin: parsed.gstin?.trim() || null,
            pan: parsed.pan?.trim() || null,
            logoDocumentKey: logoPath,
            description: parsed.description?.trim() || null,
            addressLine1: parsed.addressLine1.trim(),
            addressLine2: parsed.addressLine2?.trim() || null,
            city: parsed.city.trim(),
            state: parsed.state.trim(),
            pinCode: parsed.pinCode.trim(),
            country: parsed.country.trim(),
            adminFullName: parsed.adminFullName.trim(),
            adminEmail,
            adminPhone: parsed.adminPhone.trim(),
            baseCurrency: parsed.baseCurrency,
            timezone: parsed.timezone,
            financialYearStart: parsed.financialYearStartMonth,
            selectedPlanId: plan.id,
            acceptedTerms: parsed.acceptedTerms,
            acceptedPrivacy: parsed.acceptedPrivacy,
            status: RegistrationStatus.PENDING,
          },
        });

        await tx.platformNotification.create({
          data: {
            title: 'New Company Registration',
            message: `${created.companyName} (${created.registrationRef}) submitted a registration request.`,
            type: 'COMPANY_REGISTRATION',
            actionLink: '/platform/registrations',
          },
        });

        await tx.platformAuditEvent.create({
          data: {
            actorEmail: adminEmail,
            action: 'COMPANY_REGISTRATION_SUBMITTED',
            entityType: 'CompanyRegistration',
            entityReference: created.registrationRef,
            detailsJson: {
              companyName: created.companyName,
              industry: created.industry,
              planCode: plan.code,
            },
            requestId: (res.locals.requestId as string) || 'public',
          },
        });

        return created;
      });

      let confirmationEmailStatus = 'SKIPPED';
      if (!adminEmail.endsWith('@example.com') && env.BREVO_API_KEY) {
        const emailRes = await sendPlatformEmail({
          recipient: adminEmail,
          subject: `EnterpriseX Registration Received — ${registration.registrationRef}`,
          htmlContent: `<p>Hello ${registration.adminFullName},</p><p>Thank you for registering <strong>${registration.companyName}</strong> on EnterpriseX.</p><p>Your registration reference is <strong>${registration.registrationRef}</strong>. Our platform team will review your request shortly.</p>`,
        });
        confirmationEmailStatus = emailRes.status;
      }

      return sendSuccess(
        res,
        {
          id: registration.id,
          registrationReference: registration.registrationRef,
          companyName: registration.companyName,
          status: registration.status,
          confirmationEmailStatus,
        },
        'Company registration submitted successfully. Your request is awaiting approval.',
        201
      );
    } catch (err) {
      next(err);
    }
  }
);
