/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'dotenv/config';
import dns from 'node:dns';
import express from 'express';
import session from 'express-session';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Request, Response } from 'express';

dns.setDefaultResultOrder('ipv4first');
import {
  adminUpdateUserRole,
  authenticateUser,
  changeUserPassword,
  getSessionSecret,
  listAllUsers,
  registerUser,
  SHORT_LIVED_TOKEN_TTL_MS,
  signSessionToken,
  updateUserProfile,
} from './src/server/authStore.ts';
import {
  attachSessionUser,
  LEGACY_SESSION_COOKIE_NAME,
  requireAuth,
  requireRole,
  SESSION_COOKIE_NAME,
  type AuthenticatedRequest,
} from './src/server/authMiddleware.ts';
import { createServerSessionStore } from './src/server/sessionStore.ts';
import {
  applySessionCookieSettings,
  createRateLimiter,
  csrfProtectionMiddleware,
  getSessionCookieSettings,
} from './src/server/securityMiddleware.ts';
import {
  createPropertyEnquiry,
  createPropertyForActor,
  deletePropertyForActor,
  getPropertyByIdForActor,
  listHistoricalBengaluruInsights,
  listEnquiriesForSender,
  listManageableEnquiries,
  listManageableProperties,
  listPublicProperties,
  listVerificationLogsForProperty,
  resetDemoSampleProperties,
  updateEnquiryStatusForActor,
  updatePropertyForActor,
  verifyPropertyByAdmin,
  type AdminVerificationDecision,
} from './src/server/propertyStore.ts';
import {
  filterPropertiesForSearch,
  type AmenityMatchMode,
} from './src/utils/amenities.ts';
import {
  checkSupabaseReady,
  getSupabaseEnvStatus,
} from './src/server/supabaseClient.ts';
import {
  getPhase2MigrationSql,
  runPhase2Migration,
} from './src/server/migratePhase1Data.ts';
import {
  getLastBengaluruImportReport,
  runBengaluruDatasetImport,
  verifyBengaluruImportInSupabase,
} from './src/server/importBengaluruDataset.ts';
import {
  createUserFeedback,
  listUserFeedbackForActor,
  reviewUserFeedbackByAdmin,
} from './src/server/feedbackStore.ts';
import type {
  ChangePasswordPayload,
  LoginPayload,
  RegisterPayload,
  UpdateProfilePayload,
  UserProfile,
  UserRole,
} from './src/types/auth.ts';
import type { VerificationStatus } from './src/types/property.ts';

const PORT = Number(process.env.PORT || 3000);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

async function establishServerSession(req: Request, user: UserProfile): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    if (!req.session) {
      resolve();
      return;
    }
    req.session.regenerate((regenErr) => {
      if (regenErr) {
        reject(regenErr);
        return;
      }
      if (req.session.cookie) {
        applySessionCookieSettings(req.session.cookie, req);
      }
      req.session.userId = user.id;
      req.session.role = user.role;
      req.session.createdAt = new Date().toISOString();
      req.session.save((saveErr) => {
        if (saveErr) {
          reject(saveErr);
          return;
        }
        resolve();
      });
    });
  });
}

export async function createApp(options?: { skipFrontendMiddleware?: boolean }) {
  const {
    store: sessionStore,
    storeKind: sessionStoreKind,
    close: closeSessionStore,
  } = await createServerSessionStore();

  const loginLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxRequests: 15,
    keyPrefix: 'login',
    message: 'Too many sign-in attempts. Please wait a few minutes and try again.',
  });
  const registerLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxRequests: 10,
    keyPrefix: 'register',
    message: 'Too many registration attempts. Please try again shortly.',
  });
  const enquiryLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxRequests: 10,
    keyPrefix: 'enquiry',
    message: 'Too many enquiries submitted. Please try again later.',
  });

  const app = express();
  app.locals.closeSessionStore = async () => {
    loginLimiter.close();
    registerLimiter.close();
    enquiryLimiter.close();
    await closeSessionStore();
  };
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.use(
    session({
      name: SESSION_COOKIE_NAME,
      secret: getSessionSecret(),
      store: sessionStore,
      resave: false,
      saveUninitialized: false,
      rolling: true,
      proxy: true,
      cookie: {
        httpOnly: true,
        path: '/',
        maxAge: 7 * 24 * 60 * 60 * 1000,
        sameSite: IS_PRODUCTION ? 'none' : 'lax',
        secure: IS_PRODUCTION,
        partitioned: IS_PRODUCTION,
      },
    })
  );

  app.use((req, _res, next) => {
    if (req.session?.cookie) {
      applySessionCookieSettings(req.session.cookie, req);
    }
    next();
  });

  app.use(attachSessionUser);
  app.use('/api', csrfProtectionMiddleware);

  // --- Health, DB Status & Auth Config ---
  app.get('/api/health', async (_req, res) => {
    const db = await checkSupabaseReady();
    const effectiveSessionStore =
      sessionStoreKind === 'connect-pg-simple'
        ? 'connect-pg-simple'
        : db.configured && db.schemaReady
          ? 'supabase-user-sessions'
          : 'file-session-store';
    res.json({
      status: 'ok',
      phase: 'phase-2-database',
      storageMode: db.configured && db.schemaReady ? 'supabase-postgres' : 'local-fallback',
      sessionStore: effectiveSessionStore,
    });
  });

  app.get('/api/db/status', async (_req, res) => {
    const envStatus = getSupabaseEnvStatus();
    const readiness = await checkSupabaseReady(true);
    const effectiveSessionStore =
      sessionStoreKind === 'connect-pg-simple'
        ? 'connect-pg-simple'
        : readiness.configured && readiness.schemaReady
          ? 'supabase-user-sessions'
          : 'file-session-store';
    const lastHistReport = getLastBengaluruImportReport();
    const liveHistVerification =
      readiness.configured && readiness.schemaReady
        ? await verifyBengaluruImportInSupabase()
        : null;
    res.json({
      ...envStatus,
      connected: readiness.connected,
      schemaReady: readiness.schemaReady,
      mode:
        readiness.configured && readiness.schemaReady
          ? 'supabase-postgres'
          : 'local-fallback',
      sessionStore: effectiveSessionStore,
      reason: readiness.reason || null,
      historicalBengaluruImport: {
        lastRunInsertedCount: lastHistReport?.insertedCount ?? null,
        lastRunSkippedCount: lastHistReport?.skippedExistingCount ?? null,
        lastRunErrors: lastHistReport?.errors ?? [],
        liveDbVerification: liveHistVerification,
      },
    });
  });

  app.get('/api/auth/config', (_req, res) => {
    res.json({
      adminInviteConfigured: Boolean(process.env.ADMIN_INVITE_CODE?.trim()),
    });
  });

  // --- Phase 1 Authentication Routes (Preserved & Express-Session Backed) ---
  app.post(
    '/api/auth/register',
    registerLimiter.middleware,
    async (req: Request, res: Response) => {
    try {
      const body = req.body as RegisterPayload;
      const result = await registerUser(body);

      if (result.error || !result.user) {
        res.status(result.status || 400).json({ error: result.error });
        return;
      }

      await establishServerSession(req, result.user);
      const sessionExpiresAt = Date.now() + SHORT_LIVED_TOKEN_TTL_MS;
      const token = signSessionToken(result.user, req.sessionID);
      res.status(201).json({
        user: result.user,
        sessionToken: token,
        sessionExpiresAt,
      });
    } catch (err) {
      console.error('Register error:', err);
      res.status(500).json({ error: 'Failed to process registration.' });
    }
  });

  app.post(
    '/api/auth/login',
    loginLimiter.middleware,
    async (req: Request, res: Response) => {
    try {
      const body = req.body as LoginPayload;
      const result = await authenticateUser(body.email, body.password);

      if (result.error || !result.user) {
        res.status(result.status || 401).json({ error: result.error });
        return;
      }

      await establishServerSession(req, result.user);
      const sessionExpiresAt = Date.now() + SHORT_LIVED_TOKEN_TTL_MS;
      const token = signSessionToken(result.user, req.sessionID);
      res.status(200).json({
        user: result.user,
        sessionToken: token,
        sessionExpiresAt,
      });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'Failed to process sign in.' });
    }
  });

  app.post('/api/auth/logout', async (req: AuthenticatedRequest, res: Response) => {
    const cookieOpts = getSessionCookieSettings(req);

    const boundSid = req.authSessionId;
    try {
      if (req.session) {
        await new Promise<void>((resolve) => {
          req.session.destroy(() => resolve());
        });
      }
      if (boundSid && boundSid !== req.sessionID && req.sessionStore) {
        await new Promise<void>((resolve) => {
          req.sessionStore.destroy(boundSid, () => resolve());
        });
      }
    } catch {
      // Still clear cookies even if store destroy encountered an error
    }

    res.clearCookie(SESSION_COOKIE_NAME, cookieOpts);
    res.clearCookie(LEGACY_SESSION_COOKIE_NAME, cookieOpts);
    res.status(200).json({ success: true });
  });

  app.get('/api/auth/me', (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser) {
      res.status(200).json({ user: null });
      return;
    }
    const activeSid = req.authSessionId || (req.session?.userId ? req.sessionID : undefined);
    const sessionExpiresAt = Date.now() + SHORT_LIVED_TOKEN_TTL_MS;
    const sessionToken = signSessionToken(req.authUser, activeSid);
    res.status(200).json({
      user: req.authUser,
      sessionToken,
      sessionExpiresAt,
    });
  });

  app.patch(
    '/api/auth/profile',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as UpdateProfilePayload;
        const result = await updateUserProfile(req.authUser!.id, body);

        if (result.error || !result.user) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }

        res.status(200).json({ user: result.user });
      } catch (err) {
        console.error('Update profile error:', err);
        res.status(500).json({ error: 'Failed to update profile.' });
      }
    }
  );

  app.post(
    '/api/auth/change-password',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as ChangePasswordPayload;
        const result = await changeUserPassword(
          req.authUser!.id,
          body.currentPassword,
          body.newPassword
        );

        if (result.error) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }

        res.status(200).json({ success: true });
      } catch (err) {
        console.error('Change password error:', err);
        res.status(500).json({ error: 'Failed to update password.' });
      }
    }
  );

  // --- Role-Protected Admin User Management ---
  app.get(
    '/api/admin/users',
    requireAuth,
    requireRole(['admin']),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const users = await listAllUsers();
        res.status(200).json({ users });
      } catch (err) {
        console.error('List users error:', err);
        res.status(500).json({ error: 'Failed to load user directory.' });
      }
    }
  );

  app.patch(
    '/api/admin/users/:id/role',
    requireAuth,
    requireRole(['admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const targetId = String(req.params.id || '');
        const { role, isVerified } = req.body as {
          role: UserRole;
          isVerified?: boolean;
        };

        const result = await adminUpdateUserRole(
          req.authUser!.id,
          targetId,
          role,
          isVerified
        );
        if (result.error || !result.user) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }

        res.status(200).json({ user: result.user });
      } catch (err) {
        console.error('Admin role update error:', err);
        res.status(500).json({ error: 'Failed to update user role.' });
      }
    }
  );

  app.get(
    '/api/admin/db/migration-sql',
    requireAuth,
    requireRole(['admin']),
    (_req: AuthenticatedRequest, res: Response) => {
      const sql = getPhase2MigrationSql();
      if (!sql) {
        res.status(404).json({ error: 'Migration SQL file not found.' });
        return;
      }
      res.status(200).json({ filename: '001_phase2_schema.sql', sql });
    }
  );

  app.post(
    '/api/admin/db/migrate',
    requireAuth,
    requireRole(['admin']),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const report = await runPhase2Migration();
        res.status(report.executed ? 200 : 503).json(report);
      } catch (err) {
        console.error('Manual migration trigger error:', err);
        res.status(500).json({ error: 'Migration failed unexpectedly.' });
      }
    }
  );

  app.post(
    '/api/admin/db/import-bengaluru',
    requireAuth,
    requireRole(['admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const apply = Boolean((req.body as { apply?: boolean } | undefined)?.apply ?? true);
        const report = await runBengaluruDatasetImport({ apply });
        res.status(report.supabaseReady && report.errors.length === 0 ? 200 : 503).json(report);
      } catch (err) {
        console.error('Manual Bengaluru dataset import error:', err);
        res.status(500).json({ error: 'Bengaluru dataset import failed unexpectedly.' });
      }
    }
  );

  // --- Phase 2 Public & Role-Protected Property Routes ---
  app.get('/api/properties', async (req: Request, res: Response) => {
    try {
      const properties = await listPublicProperties();
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const locality = typeof req.query.locality === 'string' ? req.query.locality : undefined;
      const category = typeof req.query.category === 'string' ? req.query.category : undefined;
      const subType = typeof req.query.subType === 'string' ? req.query.subType : undefined;
      const bhk = typeof req.query.bhk === 'string' ? req.query.bhk : undefined;
      const furnishing = typeof req.query.furnishing === 'string' ? req.query.furnishing : undefined;
      const rawAmenities = req.query.amenities;
      const amenitiesList =
        typeof rawAmenities === 'string'
          ? rawAmenities
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : Array.isArray(rawAmenities)
            ? rawAmenities.map((s) => String(s).trim()).filter(Boolean)
            : undefined;
      const amenityMode: AmenityMatchMode | undefined =
        req.query.amenityMode === 'any' || req.query.amenityMode === 'all'
          ? req.query.amenityMode
          : undefined;
      const minBudget =
        typeof req.query.minBudget === 'string' && req.query.minBudget.trim() !== ''
          ? Number(req.query.minBudget)
          : undefined;
      const maxBudget =
        typeof req.query.maxBudget === 'string' && req.query.maxBudget.trim() !== ''
          ? Number(req.query.maxBudget)
          : undefined;
      const metro = req.query.metro === 'true' ? true : undefined;

      const hasQueryFilters = Boolean(
        q ||
          locality ||
          category ||
          subType ||
          bhk ||
          furnishing ||
          (amenitiesList && amenitiesList.length > 0) ||
          minBudget !== undefined ||
          maxBudget !== undefined ||
          metro !== undefined
      );

      if (!hasQueryFilters) {
        res.status(200).json({ properties });
        return;
      }

      const filtered = filterPropertiesForSearch(properties, {
        searchQuery: q,
        selectedLocality: locality,
        selectedCategory: category,
        propertySubType: subType,
        preferredBhk: bhk,
        preferredFurnishing: furnishing,
        minBudget,
        maxBudget,
        requiresMetroOnly: metro,
        selectedAmenities: amenitiesList,
        amenityMatchMode: amenityMode || 'all',
      });

      res.status(200).json({ properties: filtered.matchedProperties });
    } catch (err) {
      console.error('List public properties error:', err);
      res.status(500).json({ error: 'Failed to load property listings.' });
    }
  });

  // Dedicated read-only historical dataset insights endpoint (isolated from live listings)
  app.get('/api/historical-insights', async (_req: Request, res: Response) => {
    try {
      const result = await listHistoricalBengaluruInsights();
      res.status(200).json({
        records: result.records,
        totalCount: result.records.length,
        source: result.source,
        notice:
          'Historical dataset: April–July 2022. These records are for academic analysis and do not represent current property availability or current market prices.',
      });
    } catch (err) {
      console.error('Historical insights endpoint error:', err);
      res.status(500).json({ error: 'Failed to load historical Bengaluru rental dataset.' });
    }
  });

  app.get(
    '/api/manage/properties',
    requireAuth,
    requireRole(['owner', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const properties = await listManageableProperties(req.authUser!);
        res.status(200).json({ properties });
      } catch (err) {
        console.error('List manageable properties error:', err);
        res.status(500).json({ error: 'Failed to load management properties.' });
      }
    }
  );

  app.get('/api/properties/:id', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const prop = await getPropertyByIdForActor(String(req.params.id || ''), req.authUser);
      if (!prop) {
        res.status(404).json({ error: 'Property listing not found or unavailable.' });
        return;
      }
      res.status(200).json({ property: prop });
    } catch (err) {
      console.error('Get property error:', err);
      res.status(500).json({ error: 'Failed to fetch property.' });
    }
  });

  app.post(
    '/api/properties',
    requireAuth,
    requireRole(['owner', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await createPropertyForActor(req.body, req.authUser!);
        if (result.error || !result.property) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }
        res.status(201).json({ property: result.property });
      } catch (err) {
        console.error('Create property error:', err);
        res.status(500).json({ error: 'Failed to create property listing.' });
      }
    }
  );

  app.post(
    '/api/properties/reset-demo',
    requireAuth,
    requireRole(['admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await resetDemoSampleProperties(req.authUser!);
        if (result.error) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }
        res.status(200).json({ properties: result.properties });
      } catch (err) {
        console.error('Reset demo properties error:', err);
        res.status(500).json({ error: 'Failed to reset sample dataset.' });
      }
    }
  );

  app.patch(
    '/api/properties/:id',
    requireAuth,
    requireRole(['owner', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await updatePropertyForActor(
          String(req.params.id || ''),
          req.body,
          req.authUser!
        );
        if (result.error || !result.property) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }
        res.status(200).json({ property: result.property });
      } catch (err) {
        console.error('Update property error:', err);
        res.status(500).json({ error: 'Failed to update property listing.' });
      }
    }
  );

  app.delete(
    '/api/properties/:id',
    requireAuth,
    requireRole(['owner', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await deletePropertyForActor(
          String(req.params.id || ''),
          req.authUser!
        );
        if (result.error) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }
        res.status(200).json({ success: true });
      } catch (err) {
        console.error('Delete property error:', err);
        res.status(500).json({ error: 'Failed to delete property listing.' });
      }
    }
  );

  app.patch(
    '/api/properties/:id/verify',
    requireAuth,
    requireRole(['admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { decision, notes, verificationStatus } = req.body as {
          decision: AdminVerificationDecision;
          notes?: string;
          verificationStatus?: VerificationStatus;
        };

        const result = await verifyPropertyByAdmin(
          String(req.params.id || ''),
          decision,
          req.authUser!,
          notes || '',
          verificationStatus
        );

        if (result.error || !result.property) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }

        res.status(200).json({ property: result.property });
      } catch (err) {
        console.error('Admin verify property error:', err);
        res.status(500).json({ error: 'Failed to update verification decision.' });
      }
    }
  );

  app.get(
    '/api/properties/:id/verification-logs',
    requireAuth,
    requireRole(['owner', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await listVerificationLogsForProperty(
          String(req.params.id || ''),
          req.authUser!
        );
        if (result.error) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }
        res.status(200).json({ logs: result.logs || [] });
      } catch (err) {
        console.error('Verification logs error:', err);
        res.status(500).json({ error: 'Failed to load verification logs.' });
      }
    }
  );

  app.post(
    '/api/properties/:id/enquiries',
    enquiryLimiter.middleware,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await createPropertyEnquiry(
          String(req.params.id || ''),
          req.body,
          req.authUser
        );
        if (result.error || !result.enquiry) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }
        res.status(201).json({ enquiry: result.enquiry });
      } catch (err) {
        console.error('Enquiry creation error:', err);
        res.status(500).json({ error: 'Failed to submit enquiry.' });
      }
    }
  );

  app.get(
    '/api/enquiries/mine',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await listEnquiriesForSender(req.authUser!);
        if (result.error) {
          res.status(result.status || 500).json({ error: result.error });
          return;
        }
        res.status(200).json({ enquiries: result.enquiries || [] });
      } catch (err) {
        console.error('List sender enquiries error:', err);
        res.status(500).json({ error: 'Failed to load your submitted enquiries.' });
      }
    }
  );

  app.get(
    '/api/manage/enquiries',
    requireAuth,
    requireRole(['owner', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await listManageableEnquiries(req.authUser!);
        if (result.error) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }
        res.status(200).json({ enquiries: result.enquiries || [] });
      } catch (err) {
        console.error('List manageable enquiries error:', err);
        res.status(500).json({ error: 'Failed to load property enquiries.' });
      }
    }
  );

  app.patch(
    '/api/enquiries/:id',
    requireAuth,
    requireRole(['owner', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { status } = req.body as { status: 'open' | 'responded' | 'closed' };
        const result = await updateEnquiryStatusForActor(
          String(req.params.id || ''),
          status,
          req.authUser!
        );
        if (result.error || !result.enquiry) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }
        res.status(200).json({ enquiry: result.enquiry });
      } catch (err) {
        console.error('Update enquiry status error:', err);
        res.status(500).json({ error: 'Failed to update enquiry status.' });
      }
    }
  );

  // --- Phase 2 Authenticated User Feedback & Admin Review Routes ---
  app.post(
    '/api/feedback',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await createUserFeedback(req.authUser!, req.body || {});
        if (result.error || !result.feedback) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }
        res.status(201).json({ feedback: result.feedback });
      } catch (err) {
        console.error('Create feedback error:', err);
        res.status(500).json({ error: 'Failed to submit feedback.' });
      }
    }
  );

  app.get(
    '/api/feedback',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await listUserFeedbackForActor(req.authUser!);
        if (result.error) {
          res.status(result.status || 500).json({ error: result.error });
          return;
        }
        res.status(200).json({ feedback: result.feedback || [] });
      } catch (err) {
        console.error('List feedback error:', err);
        res.status(500).json({ error: 'Failed to load feedback records.' });
      }
    }
  );

  app.patch(
    '/api/feedback/:id',
    requireAuth,
    requireRole(['admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await reviewUserFeedbackByAdmin(
          String(req.params.id || ''),
          req.authUser!,
          req.body || {}
        );
        if (result.error || !result.feedback) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }
        res.status(200).json({ feedback: result.feedback });
      } catch (err) {
        console.error('Review feedback error:', err);
        res.status(500).json({ error: 'Failed to update feedback review.' });
      }
    }
  );

  // --- Frontend Serving (Vite Dev Middleware or Production Static Dist) ---
  if (!options?.skipFrontendMiddleware) {
    if (!IS_PRODUCTION) {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(process.cwd(), 'dist');
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  return app;
}

async function startServer() {
  const app = await createApp();
  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);

    // Run idempotent Phase 2 migration asynchronously after port is bound
    // so Cloud Run / container health probes succeed immediately.
    runPhase2Migration()
      .then(async (migrationReport) => {
        if (migrationReport.executed) {
          console.log(
            `[Phase 2 DB] Supabase PostgreSQL active. Migrated ${migrationReport.usersInserted} users, ${migrationReport.propertiesInserted} properties.`
          );
          const histReport = await runBengaluruDatasetImport({ apply: true });
          console.log(
            `[Bengaluru Historical CSV] Inserted ${histReport.insertedCount}, skipped ${histReport.skippedExistingCount}, DB historical=${histReport.dbVerification?.totalHistoricalRowsInDb ?? 0}, unpublished=${histReport.dbVerification?.unpublishedHistoricalRowsInDb ?? 0}, sampleIntact=${histReport.dbVerification?.samplePropertiesIntact ?? false}.`
          );
        } else {
          console.log(
            `[Phase 2 DB] Running in local fallback storage (${migrationReport.reason})`
          );
        }
      })
      .catch((err) => {
        console.warn('[Phase 2 DB] Startup migration check skipped:', err);
      });
  });

  const shutdown = () => {
    httpServer.close(() => {
      Promise.resolve(app.locals.closeSessionStore?.()).finally(() => {
        process.exit(0);
      });
    });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

function isExecutedDirectly(): boolean {
  if (typeof process.argv[1] !== 'string' || !process.argv[1]) return false;
  try {
    const resolvedArgv = fs.realpathSync(path.resolve(process.argv[1]));
    return import.meta.url === pathToFileURL(resolvedArgv).href;
  } catch {
    return import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
  }
}

if (isExecutedDirectly() && process.env.CREDS_DISABLE_AUTOSTART !== 'true') {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}

