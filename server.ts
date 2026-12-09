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
  PreferencesPersistenceError,
  getAllPropertyViewCounts,
  getPreferencesStorageStatus,
  getUserRecommendationPreferences,
  hydrateUserProfile,
  hydrateUserProfilesList,
  incrementPropertyViewCount,
  isMissingPreferencesSchemaError,
  saveProviderAccountType,
  saveUserOnboardingPreferences,
  saveUserRecommendationPreferences,
  toggleUserSavedProperty,
} from './src/server/preferencesStore.ts';
import {
  MARKETPLACE_CATEGORIES,
  resolveMarketplaceCategory,
  resolveTransactionType,
} from './src/utils/marketplaceHelpers.ts';
import {
  checkSupabaseReady,
  getSupabaseEnvStatus,
} from './src/server/supabaseClient.ts';
import {
  getPhase2MigrationSql,
  listAllMigrationSqlScripts,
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
import {
  getMlModelSummary,
  predictRentForProperty,
  predictRentWithLoadedModel,
  validateRentPredictionPayload,
} from './src/server/ml/modelLoader.ts';
import {
  fetchAndImportRentWiseCurrentMarket,
  getCurrentMarketSummary,
  syncStoredCurrentMarketToSupabase,
} from './src/server/currentMarketDataset.ts';
import {
  GenuinePersistenceError,
  deleteGenuinePropertyByAdmin,
  generateGenuineCsvTemplate,
  getGenuinePropertyByIdForActor,
  getGenuineStorageStatus,
  importGenuineCsvRows,
  listGenuineVerificationLogs,
  listManageableGenuineProperties,
  listPublicGenuineProperties,
  previewGenuineCsvImport,
  syncLocalGenuinePropertiesToSupabase,
  updateGenuineAvailabilityByAdmin,
  updateGenuinePropertyByAdmin,
  verifyGenuinePropertyByAdmin,
} from './src/server/genuinePropertyStore.ts';
import { normalizeBhkToLabel } from './src/utils/currentMarketBenchmark.ts';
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

function sendGenuineError(res: Response, err: unknown, fallbackMessage: string): void {
  const status = err instanceof GenuinePersistenceError ? err.statusCode : 500;
  const message =
    err instanceof GenuinePersistenceError && err.message ? err.message : fallbackMessage;
  res.status(status).json({ error: message });
}

function sendPreferencesError(res: Response, err: unknown, fallbackMessage: string): void {
  const status = err instanceof PreferencesPersistenceError ? err.statusCode : 500;
  const message =
    err instanceof PreferencesPersistenceError && err.message ? err.message : fallbackMessage;
  res.status(status).json({ error: message });
}

async function loadPublicPropertiesWithGenuineIsolation() {
  const catalogPromise = listPublicProperties();
  const genuinePromise = listPublicGenuineProperties().catch((err) => {
    const reason = err instanceof Error ? err.message : String(err);
    console.warn(
      '[Public Properties] Genuine-properties query failed; continuing with catalog listings only:',
      reason
    );
    return [] as Awaited<ReturnType<typeof listPublicGenuineProperties>>;
  });

  const [catalogProperties, genuineProperties] = await Promise.all([
    catalogPromise,
    genuinePromise,
  ]);

  return [...genuineProperties, ...catalogProperties];
}

let migration005NoticeLogged = false;
function warnMigration005Once(context: string, _err: unknown): void {
  if (migration005NoticeLogged) return;
  migration005NoticeLogged = true;
  console.info(
    `[Preferences/005 Isolation] ${context}. Apply supabase/migrations/005_user_preferences_and_metrics.sql in Supabase to enable cloud preference & metric persistence (see /api/db/status).`
  );
}

async function hydrateUserProfileWithMigrationIsolation(user: UserProfile): Promise<UserProfile> {
  try {
    return await hydrateUserProfile(user);
  } catch (err) {
    if (isMissingPreferencesSchemaError(err)) {
      warnMigration005Once(
        'User preferences hydration skipped because Migration 005 tables are not created yet',
        err
      );
      return user;
    }
    throw err;
  }
}

async function hydrateUserProfilesListWithMigrationIsolation(
  users: UserProfile[]
): Promise<UserProfile[]> {
  try {
    return await hydrateUserProfilesList(users);
  } catch (err) {
    if (isMissingPreferencesSchemaError(err)) {
      warnMigration005Once(
        'User preferences list hydration skipped because Migration 005 tables are not created yet',
        err
      );
      return users;
    }
    throw err;
  }
}

async function getAllPropertyViewCountsWithMigrationIsolation(): Promise<Record<string, number>> {
  try {
    return await getAllPropertyViewCounts();
  } catch (err) {
    if (isMissingPreferencesSchemaError(err)) {
      warnMigration005Once(
        'Property view counts skipped because Migration 005 tables are not created yet',
        err
      );
      return {};
    }
    throw err;
  }
}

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
  app.use(express.json({ limit: '2mb' }));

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
    const cmSummary = await getCurrentMarketSummary();
    const genuineStatus = await getGenuineStorageStatus();
    const preferencesStatus = await getPreferencesStorageStatus();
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
      currentMarketBenchmarks: {
        tableReady: cmSummary.supabaseTableReady,
        storageMode: cmSummary.storageMode,
        rowCountInDb: cmSummary.supabaseRowCount ?? 0,
        latestMarketsCount: cmSummary.latestBenchmarks.length,
      },
      genuineProperties: genuineStatus,
      preferencesPersistence: preferencesStatus,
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

      if (body.providerAccountType && result.user.role === 'owner') {
        try {
          await saveProviderAccountType(result.user.id, body.providerAccountType);
        } catch (prefErr) {
          if (isMissingPreferencesSchemaError(prefErr)) {
            warnMigration005Once(
              'Provider account type persistence skipped because Migration 005 tables are not created yet',
              prefErr
            );
          } else {
            throw prefErr;
          }
        }
      }
      const hydratedUser = await hydrateUserProfileWithMigrationIsolation(result.user);
      await establishServerSession(req, hydratedUser);
      const sessionExpiresAt = Date.now() + SHORT_LIVED_TOKEN_TTL_MS;
      const token = signSessionToken(hydratedUser, req.sessionID);
      res.status(201).json({
        user: hydratedUser,
        sessionToken: token,
        sessionExpiresAt,
      });
    } catch (err) {
      console.error('Register error:', err);
      sendPreferencesError(res, err, 'Failed to process registration.');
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

      const hydratedUser = await hydrateUserProfileWithMigrationIsolation(result.user);
      await establishServerSession(req, hydratedUser);
      const sessionExpiresAt = Date.now() + SHORT_LIVED_TOKEN_TTL_MS;
      const token = signSessionToken(hydratedUser, req.sessionID);
      res.status(200).json({
        user: hydratedUser,
        sessionToken: token,
        sessionExpiresAt,
      });
    } catch (err) {
      console.error('Login error:', err);
      sendPreferencesError(res, err, 'Failed to process sign in.');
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

  app.get('/api/auth/me', async (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser) {
      res.status(200).json({ user: null });
      return;
    }
    try {
      const hydratedUser = await hydrateUserProfileWithMigrationIsolation(req.authUser);
      const activeSid = req.authSessionId || (req.session?.userId ? req.sessionID : undefined);
      const sessionExpiresAt = Date.now() + SHORT_LIVED_TOKEN_TTL_MS;
      const sessionToken = signSessionToken(hydratedUser, activeSid);
      res.status(200).json({
        user: hydratedUser,
        sessionToken,
        sessionExpiresAt,
      });
    } catch (err) {
      console.error('Fetch current user error:', err);
      sendPreferencesError(res, err, 'Failed to load authenticated profile.');
    }
  });

  app.patch(
    '/api/auth/profile',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as UpdateProfilePayload;
        if (
          req.authUser!.role === 'user' &&
          body?.providerAccountType !== undefined &&
          String(body.providerAccountType).trim() !== ''
        ) {
          res.status(403).json({
            error: 'Seeker accounts cannot configure provider account settings.',
          });
          return;
        }

        const result = await updateUserProfile(req.authUser!.id, body);

        if (result.error || !result.user) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }

        if (body.providerAccountType && (result.user.role === 'owner' || result.user.role === 'admin')) {
          try {
            await saveProviderAccountType(result.user.id, body.providerAccountType);
          } catch (prefErr) {
            if (isMissingPreferencesSchemaError(prefErr)) {
              warnMigration005Once(
                'Provider account type persistence skipped because Migration 005 tables are not created yet',
                prefErr
              );
            } else {
              throw prefErr;
            }
          }
        }

        res.status(200).json({ user: await hydrateUserProfileWithMigrationIsolation(result.user) });
      } catch (err) {
        console.error('Update profile error:', err);
        sendPreferencesError(res, err, 'Failed to update profile.');
      }
    }
  );

  app.patch(
    '/api/auth/onboarding',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const savedPrefs = await saveUserOnboardingPreferences(req.authUser!.id, req.body || {});
        const hydratedUser = await hydrateUserProfile(req.authUser!);
        res.status(200).json({
          onboardingPreferences: savedPrefs,
          user: hydratedUser,
        });
      } catch (err) {
        console.error('Save onboarding error:', err);
        sendPreferencesError(res, err, 'Failed to save seeker onboarding preferences.');
      }
    }
  );

  app.get(
    '/api/auth/recommendation-preferences',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const recommendationPreferences = await getUserRecommendationPreferences(
          req.authUser!.id
        );
        res.status(200).json({ recommendationPreferences });
      } catch (err) {
        console.error('Load recommendation preferences error:', err);
        sendPreferencesError(res, err, 'Failed to load saved recommendation preferences.');
      }
    }
  );

  const handleSaveRecommendationPreferences = async (
    req: AuthenticatedRequest,
    res: Response
  ) => {
    try {
      const recommendationPreferences = await saveUserRecommendationPreferences(
        req.authUser!.id,
        req.body && typeof req.body === 'object' ? req.body : {}
      );
      const hydratedUser = await hydrateUserProfile(req.authUser!);
      res.status(200).json({
        recommendationPreferences,
        user: hydratedUser,
      });
    } catch (err) {
      console.error('Save recommendation preferences error:', err);
      sendPreferencesError(res, err, 'Failed to save recommendation preferences.');
    }
  };

  app.put('/api/auth/recommendation-preferences', requireAuth, handleSaveRecommendationPreferences);
  app.patch(
    '/api/auth/recommendation-preferences',
    requireAuth,
    handleSaveRecommendationPreferences
  );

  app.post(
    '/api/saved-properties/toggle',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const propertyId = String((req.body as { propertyId?: string })?.propertyId || '').trim();
        if (!propertyId || !/^[A-Za-z0-9_-]{3,80}$/.test(propertyId)) {
          res.status(400).json({ error: 'Valid propertyId is required.' });
          return;
        }
        const result = await toggleUserSavedProperty(req.authUser!.id, propertyId);
        res.status(200).json(result);
      } catch (err) {
        console.error('Toggle saved property error:', err);
        sendPreferencesError(res, err, 'Failed to update saved properties.');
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
        const users = await hydrateUserProfilesListWithMigrationIsolation(await listAllUsers());
        res.status(200).json({ users });
      } catch (err) {
        console.error('List users error:', err);
        sendPreferencesError(res, err, 'Failed to load user directory.');
      }
    }
  );

  app.get(
    '/api/admin/platform-analytics',
    requireAuth,
    requireRole(['admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const [usersRaw, allManageable, enquiriesRes, feedbackRes] = await Promise.all([
          listAllUsers(),
          listManageableProperties(req.authUser!),
          listManageableEnquiries(req.authUser!),
          listUserFeedbackForActor(req.authUser!),
        ]);

        const users = await hydrateUserProfilesListWithMigrationIsolation(usersRaw);
        const nonHistorical = allManageable.filter((p) => !String(p.id).startsWith('HIST-BLR-'));
        const historicalCount = allManageable.length - nonHistorical.length;
        const marketplaceBreakdown: Record<string, number> = {};
        for (const cat of MARKETPLACE_CATEGORIES) {
          marketplaceBreakdown[cat] = 0;
        }

        let buyCount = 0;
        let rentCount = 0;
        let sampleCount = 0;
        let verifiedCount = 0;
        let pendingCount = 0;
        let staleCount = 0;
        const nowMs = Date.now();
        const staleCutoffMs = 45 * 24 * 60 * 60 * 1000;

        for (const prop of nonHistorical) {
          const mkt = resolveMarketplaceCategory(prop);
          marketplaceBreakdown[mkt] = (marketplaceBreakdown[mkt] || 0) + 1;
          if (resolveTransactionType(prop) === 'Buy') buyCount += 1;
          else rentCount += 1;

          if (prop.isSample) sampleCount += 1;
          else if (prop.verificationStatus === 'Verified') verifiedCount += 1;

          if (prop.approvalStatus === 'pending') pendingCount += 1;
          const updatedTs = Date.parse(prop.updatedAt || prop.createdAt || '');
          if (Number.isFinite(updatedTs) && nowMs - updatedTs > staleCutoffMs) {
            staleCount += 1;
          }
        }

        const providerTypes: Record<string, number> = {};
        for (const u of users.filter((usr) => usr.role === 'owner')) {
          const pt = u.providerAccountType || 'Individual Owner (Unspecified)';
          providerTypes[pt] = (providerTypes[pt] || 0) + 1;
        }

        const allFeedback = feedbackRes.feedback || [];
        const reportedListings = allFeedback.filter((fb) =>
          String(fb.message || '').startsWith('[REPORTED LISTING]')
        );

        res.status(200).json({
          users: {
            total: users.length,
            seekers: users.filter((u) => u.role === 'user').length,
            providers: users.filter((u) => u.role === 'owner').length,
            admins: users.filter((u) => u.role === 'admin').length,
            onboardedSeekers: users.filter((u) => u.onboardingPreferences?.completed).length,
            providerTypes,
          },
          listings: {
            activeCatalogTotal: nonHistorical.length,
            publishedCount: nonHistorical.filter((p) => p.isPublished && p.approvalStatus === 'approved').length,
            pendingApprovalCount: pendingCount,
            sampleCount,
            verifiedRealCount: verifiedCount,
            historicalArchivedCount: historicalCount,
            buyCount,
            rentCount,
            staleCount,
            marketplaceBreakdown,
          },
          engagement: {
            totalEnquiries: enquiriesRes.enquiries?.length ?? 0,
            openEnquiries: (enquiriesRes.enquiries || []).filter((e) => e.status === 'open').length,
            totalFeedbackCount: allFeedback.length,
            reportedListingCount: reportedListings.length,
            openReportsCount: reportedListings.filter(
              (r) => r.status === 'submitted' || r.status === 'in_review'
            ).length,
            viewsByPropertyId: await getAllPropertyViewCountsWithMigrationIsolation(),
          },
        });
      } catch (err) {
        console.error('Admin platform analytics error:', err);
        sendPreferencesError(res, err, 'Failed to load admin platform analytics.');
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
      const migrations = listAllMigrationSqlScripts();
      if (!sql && migrations.length === 0) {
        res.status(404).json({ error: 'Migration SQL file not found.' });
        return;
      }
      res.status(200).json({ filename: '001_phase2_schema.sql', sql, migrations });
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
      const properties = await loadPublicPropertiesWithGenuineIsolation();
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const locality = typeof req.query.locality === 'string' ? req.query.locality : undefined;
      const category = typeof req.query.category === 'string' ? req.query.category : undefined;
      const rawTx = typeof req.query.transactionType === 'string' ? req.query.transactionType : undefined;
      const transactionType =
        rawTx === 'Rent' || rawTx === 'Buy' || rawTx === 'All' ? rawTx : undefined;
      const marketplaceCategory =
        typeof req.query.marketplaceCategory === 'string'
          ? (req.query.marketplaceCategory as any)
          : undefined;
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
      const parseOptionalNonNegNumber = (raw: unknown): number | undefined => {
        if (typeof raw !== 'string' || raw.trim() === '') return undefined;
        const n = Number(raw);
        return Number.isFinite(n) && n >= 0 ? n : undefined;
      };
      const minBudget = parseOptionalNonNegNumber(req.query.minBudget);
      const maxBudget = parseOptionalNonNegNumber(req.query.maxBudget);
      const minAreaSqFt = parseOptionalNonNegNumber(req.query.minArea ?? req.query.minAreaSqFt);
      const maxAreaSqFt = parseOptionalNonNegNumber(req.query.maxArea ?? req.query.maxAreaSqFt);
      const metro = req.query.metro === 'true' ? true : undefined;
      const allowedSortBy = new Set([
        'recommended',
        'rent-asc',
        'rent-desc',
        'area-asc',
        'area-desc',
        'community',
        'distance',
      ]);
      const sortBy =
        typeof req.query.sortBy === 'string' && allowedSortBy.has(req.query.sortBy)
          ? (req.query.sortBy as
              | 'recommended'
              | 'rent-asc'
              | 'rent-desc'
              | 'area-asc'
              | 'area-desc'
              | 'community'
              | 'distance')
          : undefined;

      const rawPage = parseOptionalNonNegNumber(req.query.page);
      const rawLimit = parseOptionalNonNegNumber(req.query.limit);
      const isPaginated = rawPage !== undefined || rawLimit !== undefined;
      const safeLimit =
        rawLimit !== undefined ? Math.min(100, Math.max(1, Math.round(rawLimit))) : 24;
      const safePage = rawPage !== undefined ? Math.max(1, Math.round(rawPage)) : 1;

      const hasQueryFilters = Boolean(
        q ||
          locality ||
          category ||
          transactionType ||
          marketplaceCategory ||
          subType ||
          bhk ||
          furnishing ||
          (amenitiesList && amenitiesList.length > 0) ||
          minBudget !== undefined ||
          maxBudget !== undefined ||
          minAreaSqFt !== undefined ||
          maxAreaSqFt !== undefined ||
          metro !== undefined ||
          sortBy !== undefined
      );

      const matched = hasQueryFilters
        ? filterPropertiesForSearch(properties, {
            searchQuery: q,
            selectedLocality: locality,
            selectedCategory: category,
            transactionType,
            marketplaceCategory,
            propertySubType: subType,
            preferredBhk: bhk,
            preferredFurnishing: furnishing,
            minBudget,
            maxBudget,
            minAreaSqFt,
            maxAreaSqFt,
            requiresMetroOnly: metro,
            selectedAmenities: amenitiesList,
            amenityMatchMode: amenityMode || 'all',
            sortBy,
          }).matchedProperties
        : properties;

      const totalCount = matched.length;
      if (!isPaginated) {
        res.status(200).json({
          properties: matched,
          totalCount,
        });
        return;
      }

      const totalPages = Math.max(1, Math.ceil(totalCount / safeLimit));
      const boundedPage = Math.min(safePage, totalPages);
      const start = (boundedPage - 1) * safeLimit;
      const paginated = matched.slice(start, start + safeLimit);

      res.status(200).json({
        properties: paginated,
        totalCount,
        page: boundedPage,
        limit: safeLimit,
        totalPages,
      });
    } catch (err) {
      console.error('List public properties error:', err);
      sendGenuineError(res, err, 'Failed to load property listings.');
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
        datasetMeta: Object.freeze({
          datasetTitle: 'House Rent Prediction Dataset (Bengaluru Subset)',
          sourceCsvIdentifier: 'House_Rent_Dataset_347368b0.csv',
          datasetPeriod: 'April–July 2022',
          cleaningPipeline: '4,746 India records → 886 Bengaluru records → 879 cleaned records',
          unavailableFields: Object.freeze([
            'community livability scores',
            'GPS coordinates',
            'amenities',
            'security deposits',
            'property photos',
          ]),
          attributionGapNote:
            'Original author, publication date, licence, and external download URL are not available in this repository.',
        }),
      });
    } catch (err) {
      console.error('Historical insights endpoint error:', err);
      res.status(500).json({ error: 'Failed to load historical Bengaluru rental dataset.' });
    }
  });

  // --- Machine Learning Rental Price Prediction Endpoints ---
  app.get('/api/ml/model-info', (_req: Request, res: Response) => {
    try {
      const summary = getMlModelSummary();
      res.status(200).json(summary);
    } catch (err) {
      console.error('ML model info error:', err);
      res.status(500).json({ error: 'ML model metadata is currently unavailable.' });
    }
  });

  app.get('/api/ml/property-predictions', async (_req: Request, res: Response) => {
    try {
      const properties = await loadPublicPropertiesWithGenuineIsolation();
      const modelInfo = getMlModelSummary();
      const predictionsByPropertyId: Record<string, ReturnType<typeof predictRentForProperty>> = {};
      for (const prop of properties) {
        predictionsByPropertyId[prop.id] = predictRentForProperty(prop);
      }
      res.status(200).json({
        modelInfo,
        predictionsByPropertyId,
      });
    } catch (err) {
      console.error('ML property predictions error:', err);
      sendGenuineError(res, err, 'Failed to compute ML rental estimates for listings.');
    }
  });

  app.post('/api/predict-rent', (req: Request, res: Response) => {
    try {
      const validated = validateRentPredictionPayload(req.body);
      if (validated.error || !validated.input) {
        res.status(400).json({ error: validated.error || 'Invalid prediction payload.' });
        return;
      }
      const prediction = predictRentWithLoadedModel(validated.input);
      res.status(200).json({ prediction });
    } catch (err) {
      console.error('Predict rent error:', err);
      res.status(500).json({ error: 'Failed to generate rental price prediction.' });
    }
  });

  // --- Current Verified Bengaluru Rental Market Benchmarks (Aggregate Only) ---
  app.get('/api/current-market', async (req: Request, res: Response) => {
    try {
      const rawLocality =
        typeof req.query.locality === 'string' ? req.query.locality.trim().slice(0, 100) : '';
      const rawBhk = typeof req.query.bhk === 'string' ? req.query.bhk.trim().slice(0, 20) : '';
      const normalizedBhk =
        rawBhk && rawBhk.toLowerCase() !== 'all' ? normalizeBhkToLabel(rawBhk) : null;

      if (rawBhk && rawBhk.toLowerCase() !== 'all' && !normalizedBhk) {
        res.status(400).json({ error: 'Invalid bhk filter. Use 1RK, 1BHK, 2BHK, 3BHK, or 4BHK.' });
        return;
      }

      const summary = await getCurrentMarketSummary();
      const filteredBenchmarks = summary.latestBenchmarks.filter((item) => {
        if (
          rawLocality &&
          rawLocality.toLowerCase() !== 'all' &&
          rawLocality.toLowerCase() !== 'all localities'
        ) {
          const itemLoc = item.locality.toLowerCase();
          const queryLoc = rawLocality.toLowerCase();
          if (itemLoc !== queryLoc && !itemLoc.includes(queryLoc) && !queryLoc.includes(itemLoc)) {
            return false;
          }
        }
        if (normalizedBhk && item.bhkLabel.toUpperCase() !== normalizedBhk.toUpperCase()) {
          return false;
        }
        return true;
      });

      res.status(200).json({
        ...summary,
        filteredBenchmarks,
      });
    } catch (err) {
      console.error('Current market endpoint error:', err);
      res.status(500).json({ error: 'Failed to load current Bengaluru rental market benchmarks.' });
    }
  });

  app.post(
    '/api/admin/current-market/refresh',
    requireAuth,
    requireRole(['admin']),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const summary = await fetchAndImportRentWiseCurrentMarket({ syncSupabase: true });
        res.status(200).json(summary);
      } catch (err) {
        console.error('Refresh current market error:', err);
        res.status(500).json({ error: 'Failed to refresh current rental market benchmarks.' });
      }
    }
  );

  app.post(
    '/api/admin/current-market/sync',
    requireAuth,
    requireRole(['admin']),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const syncResult = await syncStoredCurrentMarketToSupabase();
        const summary = await getCurrentMarketSummary(true);
        res.status(syncResult.synced ? 200 : 503).json({
          syncResult,
          summary,
        });
      } catch (err) {
        console.error('Sync current market to Supabase error:', err);
        res.status(500).json({ error: 'Failed to sync current rental market snapshots to Supabase.' });
      }
    }
  );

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

  // --- Manual Genuine Property Collection & CSV Import (Admin-Only) ---
  app.get(
    '/api/admin/genuine-properties/template',
    requireAuth,
    requireRole(['admin']),
    (_req: AuthenticatedRequest, res: Response) => {
      const csv = generateGenuineCsvTemplate();
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="genuine_bengaluru_properties_template.csv"'
      );
      res.status(200).send(csv);
    }
  );

  app.get(
    '/api/admin/genuine-properties',
    requireAuth,
    requireRole(['admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await listManageableGenuineProperties(req.authUser!);
        if (result.error) {
          res.status(result.status || 403).json({ error: result.error });
          return;
        }
        res.status(200).json({
          properties: result.properties || [],
          storageStatus: result.storageStatus,
        });
      } catch (err) {
        console.error('List genuine properties error:', err);
        sendGenuineError(res, err, 'Failed to load genuine property listings.');
      }
    }
  );

  app.post(
    '/api/admin/genuine-properties/preview-csv',
    requireAuth,
    requireRole(['admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const csvText = typeof req.body?.csvText === 'string' ? req.body.csvText : '';
        if (!csvText.trim()) {
          res.status(400).json({ error: 'csvText is required to preview CSV rows.' });
          return;
        }
        if (csvText.length > 1_500_000) {
          res.status(400).json({ error: 'CSV upload exceeds maximum 1.5 MB limit.' });
          return;
        }
        const preview = await previewGenuineCsvImport(csvText);
        res.status(200).json({ preview });
      } catch (err) {
        console.error('Preview genuine CSV error:', err);
        sendGenuineError(res, err, 'Failed to validate CSV contents.');
      }
    }
  );

  app.post(
    '/api/admin/genuine-properties/import-csv',
    requireAuth,
    requireRole(['admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const csvText = typeof req.body?.csvText === 'string' ? req.body.csvText : '';
        if (!csvText.trim()) {
          res.status(400).json({ error: 'csvText is required to import CSV rows.' });
          return;
        }
        if (csvText.length > 1_500_000) {
          res.status(400).json({ error: 'CSV upload exceeds maximum 1.5 MB limit.' });
          return;
        }
        const imported = await importGenuineCsvRows(csvText, req.authUser!);
        if (imported.error || !imported.result) {
          res.status(imported.status || 400).json({ error: imported.error });
          return;
        }
        res.status(imported.status || 201).json({ result: imported.result });
      } catch (err) {
        console.error('Import genuine CSV error:', err);
        sendGenuineError(res, err, 'Failed to import genuine properties.');
      }
    }
  );

  app.patch(
    '/api/admin/genuine-properties/:id',
    requireAuth,
    requireRole(['admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await updateGenuinePropertyByAdmin(
          String(req.params.id || ''),
          req.body || {},
          req.authUser!
        );
        if (result.error || !result.property) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }
        res.status(200).json({ property: result.property });
      } catch (err) {
        console.error('Edit genuine property error:', err);
        sendGenuineError(res, err, 'Failed to update genuine property listing.');
      }
    }
  );

  app.patch(
    '/api/admin/genuine-properties/:id/verify',
    requireAuth,
    requireRole(['admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { decision, notes } = req.body as {
          decision: 'approve' | 'reject' | 'changes_requested' | 'pending';
          notes?: string;
        };
        const result = await verifyGenuinePropertyByAdmin(
          String(req.params.id || ''),
          decision,
          req.authUser!,
          notes || ''
        );
        if (result.error || !result.property) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }
        res.status(200).json({ property: result.property });
      } catch (err) {
        console.error('Verify genuine property error:', err);
        sendGenuineError(res, err, 'Failed to verify genuine property details.');
      }
    }
  );

  app.patch(
    '/api/admin/genuine-properties/:id/availability',
    requireAuth,
    requireRole(['admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { isCurrentlyAvailable, availabilityConfirmationDate, notes } = req.body as {
          isCurrentlyAvailable: boolean;
          availabilityConfirmationDate?: string;
          notes?: string;
        };
        const result = await updateGenuineAvailabilityByAdmin(
          String(req.params.id || ''),
          { isCurrentlyAvailable, availabilityConfirmationDate, notes },
          req.authUser!
        );
        if (result.error || !result.property) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }
        res.status(200).json({ property: result.property });
      } catch (err) {
        console.error('Update genuine availability error:', err);
        sendGenuineError(res, err, 'Failed to update availability confirmation.');
      }
    }
  );

  app.get(
    '/api/admin/genuine-properties/:id/logs',
    requireAuth,
    requireRole(['admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await listGenuineVerificationLogs(
          String(req.params.id || ''),
          req.authUser!
        );
        if (result.error) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }
        res.status(200).json({ logs: result.logs || [] });
      } catch (err) {
        console.error('Genuine verification logs error:', err);
        sendGenuineError(res, err, 'Failed to load genuine verification audit logs.');
      }
    }
  );

  app.delete(
    '/api/admin/genuine-properties/:id',
    requireAuth,
    requireRole(['admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await deleteGenuinePropertyByAdmin(
          String(req.params.id || ''),
          req.authUser!
        );
        if (result.error) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }
        res.status(200).json({ success: true });
      } catch (err) {
        console.error('Delete genuine property error:', err);
        sendGenuineError(res, err, 'Failed to delete genuine listing.');
      }
    }
  );

  app.post(
    '/api/admin/genuine-properties/sync',
    requireAuth,
    requireRole(['admin']),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const syncResult = await syncLocalGenuinePropertiesToSupabase();
        const status = await getGenuineStorageStatus();
        res.status(syncResult.synced ? 200 : 503).json({ syncResult, storageStatus: status });
      } catch (err) {
        console.error('Sync genuine properties error:', err);
        sendGenuineError(res, err, 'Failed to sync genuine properties to Supabase.');
      }
    }
  );

  app.get('/api/properties/:id', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const targetId = String(req.params.id || '');
      let prop = await getPropertyByIdForActor(targetId, req.authUser);
      if (!prop && targetId.startsWith('GEN-BLR-')) {
        prop = await getGenuinePropertyByIdForActor(targetId, req.authUser);
      }
      if (!prop) {
        res.status(404).json({ error: 'Property listing not found or unavailable.' });
        return;
      }
      res.status(200).json({ property: prop });
    } catch (err) {
      console.error('Get property error:', err);
      sendGenuineError(res, err, 'Failed to fetch property.');
    }
  });

  app.post('/api/properties/:id/view', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const targetId = String(req.params.id || '').trim();
      if (!/^[A-Za-z0-9_-]{3,80}$/.test(targetId) || targetId.startsWith('HIST-BLR-')) {
        res.status(400).json({ error: 'Invalid or non-trackable property ID.' });
        return;
      }
      let prop = await getPropertyByIdForActor(targetId, req.authUser);
      if (!prop && targetId.startsWith('GEN-BLR-')) {
        prop = await getGenuinePropertyByIdForActor(targetId, req.authUser);
      }
      if (!prop) {
        res.status(404).json({ error: 'Property listing not found.' });
        return;
      }
      const count = await incrementPropertyViewCount(targetId);
      res.status(200).json({ propertyId: targetId, views: count });
    } catch (err) {
      if (isMissingPreferencesSchemaError(err)) {
        warnMigration005Once(
          'Property view tracking unavailable until Migration 005 is applied in Supabase',
          err
        );
      } else {
        console.error('Property view tracking error:', err);
      }
      sendPreferencesError(res, err, 'Failed to record property view.');
    }
  });

  app.get(
    '/api/manage/view-counts',
    requireAuth,
    requireRole(['owner', 'admin']),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        res.status(200).json({ viewsById: await getAllPropertyViewCounts() });
      } catch (err) {
        if (isMissingPreferencesSchemaError(err)) {
          warnMigration005Once(
            'Provider view counts unavailable until Migration 005 is applied in Supabase',
            err
          );
        } else {
          console.error('View counts fetch error:', err);
        }
        sendPreferencesError(res, err, 'Failed to load property view metrics.');
      }
    }
  );

  app.post(
    '/api/properties/:id/report',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const propertyId = String(req.params.id || '').trim();
        const reason = String((req.body as { reason?: string })?.reason || 'Data issue').trim();
        const details = String((req.body as { details?: string })?.details || '').trim();
        if (details.length < 5) {
          res.status(400).json({ error: 'Please enter at least 5 characters describing the issue.' });
          return;
        }
        const message = `[REPORTED LISTING] Reason: ${reason} — ${details}`.slice(0, 1900);
        const result = await createUserFeedback(req.authUser!, {
          category: 'property_data',
          propertyId,
          message,
        });
        if (result.error || !result.feedback) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }
        res.status(201).json({ report: result.feedback });
      } catch (err) {
        console.error('Report listing error:', err);
        res.status(500).json({ error: 'Failed to submit listing report.' });
      }
    }
  );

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
        const { decision, notes, verificationStatus, isPublished } = req.body as {
          decision: AdminVerificationDecision;
          notes?: string;
          verificationStatus?: VerificationStatus;
          isPublished?: boolean;
        };

        const result = await verifyPropertyByAdmin(
          String(req.params.id || ''),
          decision,
          req.authUser!,
          notes || '',
          verificationStatus,
          typeof isPublished === 'boolean' ? isPublished : true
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
          const currentSync = await syncStoredCurrentMarketToSupabase();
          if (currentSync.synced) {
            console.log(
              `[Current Rental Market] Synced ${currentSync.upsertedCount} aggregate market snapshots to Supabase.`
            );
          } else {
            console.log(
              `[Current Rental Market] Using verified local snapshot store (${currentSync.reason || 'table not yet provisioned'}).`
            );
          }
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

