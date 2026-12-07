import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  MarketplaceCategory,
  Property,
  PropertyCategory,
  PropertySourceCategory,
  TransactionType,
  VerificationStatus,
} from '../types/property';
import { getPropertySourceInfo, SOURCE_CATEGORY_LABELS } from '../utils/propertySource';
import {
  classifyModerationProperty,
  computeAdminModerationCounts,
  matchesAdminModerationFilters,
  sortPropertiesForAdminModeration,
  type AdminModerationSourceFilter,
  type AdminModerationStatusFilter,
} from '../utils/adminModeration';
import {
  classifyAuditLogEvent,
  formatAuditActorRole,
  formatAuditTimestamp,
  getPublicationTransitionDisplay,
  sortAuditLogsNewestFirst,
  type AuditEventType,
} from '../utils/auditTrail';
import {
  normalizeAmenitiesList,
  normalizeAmenityName,
  normalizePropertyCategory,
} from '../utils/amenities';
import {
  getDisplayPriceInfo,
  MARKETPLACE_CATEGORIES,
  resolveMarketplaceCategory,
  resolveTransactionType,
} from '../utils/marketplaceHelpers';
import {
  fetchManageablePropertiesFromApi,
  createPropertyViaApi,
  updatePropertyViaApi,
  deletePropertyViaApi,
  verifyPropertyViaApi,
  resetDemoPropertiesViaApi,
  fetchDbStatusFromApi,
  fetchMigrationSqlFromApi,
  triggerDbMigrationFromApi,
  fetchManageableEnquiriesFromApi,
  updateEnquiryStatusViaApi,
  fetchVerificationLogsFromApi,
  fetchAdminUsersFromApi,
  updateAdminUserRoleViaApi,
  fetchUserFeedbackViaApi,
  reviewUserFeedbackViaApi,
  fetchProviderViewCountsFromApi,
  fetchAdminPlatformAnalyticsFromApi,
  type AdminPlatformAnalyticsResponse,
  type AdminVerificationClientDecision,
  type DbStatusInfo,
  type MigrationReportInfo,
  type PropertyEnquiryItem,
  type VerificationLogItem,
  type UserFeedbackItem,
} from '../utils/storage';
import { useAuth } from '../context/AuthContext';
import { BENGALURU_LOCALITIES, ALL_AVAILABLE_AMENITIES } from '../data/initialProperties';
import {
  SlidersHorizontal,
  Plus,
  Edit3,
  Trash2,
  RotateCcw,
  Check,
  X,
  AlertTriangle,
  Save,
  CheckCircle2,
  XCircle,
  Clock,
  Database,
  MessageSquare,
  ShieldCheck,
  History,
  Copy,
  RefreshCw,
  FileSpreadsheet,
  Eye,
  EyeOff,
  Globe,
  Search,
  BarChart3,
  Flag,
} from 'lucide-react';
import { GenuineCsvImportPanel } from '../components/admin/GenuineCsvImportPanel';
import {
  resolvePropertyImageUrl,
  CATEGORY_FALLBACK_IMAGES,
  DEFAULT_FALLBACK_IMAGE,
} from '../utils/imageUtils';

interface ManagementPageProps {
  properties: Property[];
  onPropertiesChanged: (props: Property[]) => void;
  onPublicPropertiesRefresh?: () => Promise<void> | void;
  onSelectProperty: (prop: Property) => void;
  initialManagedProperties?: Property[];
  initialModerationStatusFilter?: AdminModerationStatusFilter;
  initialModerationSourceFilter?: AdminModerationSourceFilter;
  initialAuditModalProp?: Property | null;
  initialAuditLogs?: VerificationLogItem[];
  initialAuditLogsError?: string | null;
  initialIsLoadingLogs?: boolean;
}

export const ManagementPage: React.FC<ManagementPageProps> = ({
  properties: _publicProperties,
  onPropertiesChanged: _onPropertiesChanged,
  onPublicPropertiesRefresh,
  onSelectProperty,
  initialManagedProperties,
  initialModerationStatusFilter = 'all',
  initialModerationSourceFilter = 'all',
  initialAuditModalProp = null,
  initialAuditLogs,
  initialAuditLogsError = null,
  initialIsLoadingLogs = false,
}) => {
  const { user, authFetch } = useAuth();
  const isAdmin = user?.role === 'admin';

  const [activeSection, setActiveSection] = useState<
    | 'listings'
    | 'genuine_import'
    | 'enquiries'
    | 'feedback'
    | 'users'
    | 'platform_analytics'
    | 'database'
  >('listings');
  const [managedProperties, setManagedProperties] = useState<Property[]>(
    initialManagedProperties || []
  );
  const [isLoadingList, setIsLoadingList] = useState(!initialManagedProperties);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [moderationStatusFilter, setModerationStatusFilter] =
    useState<AdminModerationStatusFilter>(initialModerationStatusFilter);
  const [moderationSourceFilter, setModerationSourceFilter] =
    useState<AdminModerationSourceFilter>(initialModerationSourceFilter);
  const [listingSearchQuery, setListingSearchQuery] = useState('');
  const [visibleRowLimit, setVisibleRowLimit] = useState(75);

  const [enquiries, setEnquiries] = useState<PropertyEnquiryItem[]>([]);
  const [isLoadingEnquiries, setIsLoadingEnquiries] = useState(false);

  const [feedbackList, setFeedbackList] = useState<UserFeedbackItem[]>([]);
  const [isLoadingFeedback, setIsLoadingFeedback] = useState(false);
  const [feedbackNotesDraft, setFeedbackNotesDraft] = useState<Record<string, string>>({});
  const [feedbackFilterMode, setFeedbackFilterMode] = useState<'all' | 'reports'>('all');

  const [viewCountsById, setViewCountsById] = useState<Record<string, number>>({});
  const [platformAnalytics, setPlatformAnalytics] =
    useState<AdminPlatformAnalyticsResponse | null>(null);
  const [isLoadingAnalytics, setIsLoadingAnalytics] = useState(false);

  const [adminUsers, setAdminUsers] = useState<
    Array<{
      id: string;
      fullName: string;
      email: string;
      role: 'user' | 'owner' | 'admin';
      phone: string;
      persona: string;
      preferredLocality: string;
      organizationOrCollege: string;
      isVerified: boolean;
      createdAt: string;
    }>
  >([]);
  const [isLoadingUsers, setIsLoadingUsers] = useState(false);

  const [dbStatus, setDbStatus] = useState<DbStatusInfo | null>(null);
  const [migrationSql, setMigrationSql] = useState<string>('');
  const [migrationScripts, setMigrationScripts] = useState<
    Array<{ filename: string; sql: string }>
  >([]);
  const [selectedMigrationFilename, setSelectedMigrationFilename] = useState<string>(
    '001_phase2_schema.sql'
  );
  const [migrationReport, setMigrationReport] = useState<MigrationReportInfo | null>(null);
  const [isRunningMigration, setIsRunningMigration] = useState(false);
  const [sqlCopied, setSqlCopied] = useState(false);

  const [auditModalProp, setAuditModalProp] = useState<Property | null>(
    initialAuditModalProp
  );
  const [auditLogs, setAuditLogs] = useState<VerificationLogItem[]>(
    initialAuditLogs ? sortAuditLogsNewestFirst(initialAuditLogs) : []
  );
  const [isLoadingLogs, setIsLoadingLogs] = useState(initialIsLoadingLogs);
  const [auditLogsError, setAuditLogsError] = useState<string | null>(initialAuditLogsError);
  const [auditActionProp, setAuditActionProp] = useState<{
    prop: Property;
    decision: 'approve' | 'reject' | 'changes_requested' | 'publish' | 'unpublish';
  } | null>(null);
  const [auditNotes, setAuditNotes] = useState('');
  const [auditPublishOnApprove, setAuditPublishOnApprove] = useState(true);
  const [auditModalError, setAuditModalError] = useState<string | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProperty, setEditingProperty] = useState<Property | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Form states
  const [name, setName] = useState('');
  const [category, setCategory] = useState<PropertyCategory>('Student PG');
  const [transactionType, setTransactionType] = useState<TransactionType>('Rent');
  const [marketplaceCategory, setMarketplaceCategory] =
    useState<MarketplaceCategory>('PG & Co-Living');
  const [salePriceInr, setSalePriceInr] = useState<number>(0);
  const [plotDimensions, setPlotDimensions] = useState('');
  const [locality, setLocality] = useState('Koramangala');
  const [location, setLocation] = useState('');
  const [rent, setRent] = useState(15000);
  const [deposit, setDeposit] = useState(30000);
  const [distance, setDistance] = useState(1.2);
  const [nearestHub, setNearestHub] = useState('');
  const [amenities, setAmenities] = useState<string[]>(['High-Speed WiFi', 'Power Backup']);
  const [customAmenitiesText, setCustomAmenitiesText] = useState('');
  const [metroConnectivity, setMetroConnectivity] = useState(true);
  const [nearestMetroStation, setNearestMetroStation] = useState('');
  const [distanceToMetroKm, setDistanceToMetroKm] = useState(1.0);
  const [busStopProximity, setBusStopProximity] = useState('100m from Main Road');
  const [communityScore, setCommunityScore] = useState(85);
  const [verificationStatus, setVerificationStatus] = useState<VerificationStatus>('Pending Audit');
  const [areaSqFt, setAreaSqFt] = useState(250);
  const [occupancyOrType, setOccupancyOrType] = useState('Double Sharing Room');
  const [furnishing, setFurnishing] = useState<
    'Fully Furnished' | 'Semi-Furnished' | 'Unfurnished' | 'Plug & Play Commercial'
  >('Fully Furnished');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('/images/bengaluru_student_pg_1794064061182.jpg');
  const [galleryImagesText, setGalleryImagesText] = useState('');
  const [panoramaImageUrl, setPanoramaImageUrl] = useState('');
  const [sourceCategory, setSourceCategory] = useState<PropertySourceCategory>('owner_submitted');
  const [sourceName, setSourceName] = useState('');
  const [referenceOrReraId, setReferenceOrReraId] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');

  const loadManagedProperties = useCallback(async () => {
    setIsLoadingList(true);
    setErrorMessage(null);
    try {
      const list = await fetchManageablePropertiesFromApi(authFetch);
      setManagedProperties(list);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Unable to load property listings.');
    } finally {
      setIsLoadingList(false);
    }
  }, [authFetch]);

  const loadEnquiries = useCallback(async () => {
    setIsLoadingEnquiries(true);
    try {
      const list = await fetchManageableEnquiriesFromApi(authFetch);
      setEnquiries(list);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Unable to load enquiries.');
    } finally {
      setIsLoadingEnquiries(false);
    }
  }, [authFetch]);

  const loadAdminUsers = useCallback(async () => {
    if (!isAdmin) return;
    setIsLoadingUsers(true);
    try {
      const list = await fetchAdminUsersFromApi(authFetch);
      setAdminUsers(list);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Unable to load user directory.');
    } finally {
      setIsLoadingUsers(false);
    }
  }, [authFetch, isAdmin]);

  const loadAdminFeedback = useCallback(async () => {
    if (!isAdmin) return;
    setIsLoadingFeedback(true);
    try {
      const list = await fetchUserFeedbackViaApi(authFetch);
      setFeedbackList(list);
      setFeedbackNotesDraft(
        Object.fromEntries(list.map((fb) => [fb.id, fb.adminNotes || '']))
      );
    } catch (err: any) {
      setErrorMessage(err?.message || 'Unable to load user feedback.');
    } finally {
      setIsLoadingFeedback(false);
    }
  }, [authFetch, isAdmin]);

  const loadDatabaseConsole = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const status = await fetchDbStatusFromApi();
      setDbStatus(status);
      if (!migrationSql) {
        const sqlPayload = await fetchMigrationSqlFromApi(authFetch);
        setMigrationSql(sqlPayload.sql);
        if (Array.isArray(sqlPayload.migrations) && sqlPayload.migrations.length > 0) {
          setMigrationScripts(sqlPayload.migrations);
          setSelectedMigrationFilename(sqlPayload.migrations[0].filename);
        }
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed checking database diagnostics.');
    }
  }, [authFetch, isAdmin, migrationSql]);

  const loadViewCounts = useCallback(async () => {
    const counts = await fetchProviderViewCountsFromApi(authFetch);
    setViewCountsById(counts);
  }, [authFetch]);

  const loadPlatformAnalytics = useCallback(async () => {
    if (!isAdmin) return;
    setIsLoadingAnalytics(true);
    try {
      const summary = await fetchAdminPlatformAnalyticsFromApi(authFetch);
      setPlatformAnalytics(summary);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Unable to load platform analytics.');
    } finally {
      setIsLoadingAnalytics(false);
    }
  }, [authFetch, isAdmin]);

  useEffect(() => {
    loadManagedProperties();
    loadEnquiries();
    loadViewCounts();
    if (isAdmin) {
      loadDatabaseConsole();
      loadAdminFeedback();
    }
  }, [
    loadManagedProperties,
    loadEnquiries,
    loadViewCounts,
    loadDatabaseConsole,
    loadAdminFeedback,
    isAdmin,
  ]);

  useEffect(() => {
    if (activeSection === 'users' && isAdmin && adminUsers.length === 0) {
      loadAdminUsers();
    }
    if (activeSection === 'enquiries') {
      loadEnquiries();
    }
    if (activeSection === 'feedback' && isAdmin) {
      loadAdminFeedback();
    }
    if (activeSection === 'platform_analytics' && isAdmin) {
      loadPlatformAnalytics();
    }
  }, [
    activeSection,
    isAdmin,
    adminUsers.length,
    loadAdminUsers,
    loadEnquiries,
    loadAdminFeedback,
    loadPlatformAnalytics,
  ]);

  const showToast = (msg: string) => {
    setErrorMessage(null);
    setStatusMessage(msg);
    setTimeout(() => setStatusMessage(null), 3500);
  };

  // Open modal for Create
  const handleOpenCreate = () => {
    setEditingProperty(null);
    setName('');
    setCategory('Student PG');
    setTransactionType('Rent');
    setMarketplaceCategory('PG & Co-Living');
    setSalePriceInr(0);
    setPlotDimensions('');
    setLocality('Koramangala');
    setLocation('5th Block, Koramangala, Bengaluru');
    setRent(14000);
    setDeposit(28000);
    setDistance(1.2);
    setNearestHub('Forum Mall & Jyoti Nivas College');
    setAmenities(['High-Speed WiFi', 'Power Backup', 'Daily Housekeeping', 'Attached Washroom']);
    setCustomAmenitiesText('');
    setMetroConnectivity(true);
    setNearestMetroStation('South End Metro');
    setDistanceToMetroKm(1.8);
    setBusStopProximity('100m from 80ft Road');
    setCommunityScore(87);
    setVerificationStatus('Pending Audit');
    setAreaSqFt(180);
    setOccupancyOrType('Single Private Room');
    setFurnishing('Fully Furnished');
    setDescription(
      'Clean, well-maintained space with high speed fiber internet, power backup and security.'
    );
    setImageUrl('/images/bengaluru_student_pg_1794064061182.jpg');
    setGalleryImagesText('');
    setPanoramaImageUrl('');
    setSourceCategory('owner_submitted');
    setSourceName(user?.organizationOrCollege || user?.fullName || '');
    setReferenceOrReraId('');
    setSourceUrl('');
    setIsModalOpen(true);
  };

  // Open modal for Edit
  const handleOpenEdit = (prop: Property) => {
    const srcInfo = getPropertySourceInfo(prop);
    setEditingProperty(prop);
    setName(prop.name);
    setCategory(prop.category);
    setTransactionType(resolveTransactionType(prop));
    setMarketplaceCategory(resolveMarketplaceCategory(prop));
    setSalePriceInr(Number(prop.specs?.salePriceInr) || 0);
    setPlotDimensions(prop.specs?.plotDimensions || '');
    setLocality(prop.locality);
    setLocation(prop.location);
    setRent(prop.rent);
    setDeposit(prop.deposit);
    setDistance(prop.distance);
    const normalizedPropAmenities = normalizeAmenitiesList(prop.amenities);
    const presetSet = new Set(ALL_AVAILABLE_AMENITIES);
    setNearestHub(prop.nearestHub);
    setAmenities(normalizedPropAmenities.filter((a) => presetSet.has(a)));
    setCustomAmenitiesText(
      normalizedPropAmenities.filter((a) => !presetSet.has(a)).join(', ')
    );
    setMetroConnectivity(prop.transport.metroConnectivity);
    setNearestMetroStation(prop.transport.nearestMetroStation);
    setDistanceToMetroKm(prop.transport.distanceToMetroKm);
    setBusStopProximity(prop.transport.busStopProximity);
    setCommunityScore(prop.communityScore);
    setVerificationStatus(prop.verificationStatus);
    setAreaSqFt(prop.specs.areaSqFt);
    setOccupancyOrType(prop.specs.occupancyOrType);
    setFurnishing(prop.specs.furnishing);
    setDescription(prop.description);
    setImageUrl(prop.imageUrl);
    setGalleryImagesText((prop.specs?.galleryImages || []).join(', '));
    setPanoramaImageUrl(
      prop.specs?.virtualTour?.scenes?.find((s) => s.isPanorama)?.imageUrl || ''
    );
    setSourceCategory(srcInfo.sourceCategory);
    setSourceName(prop.sourceDetails?.sourceName || srcInfo.sourceName || '');
    setReferenceOrReraId(prop.sourceDetails?.referenceOrReraId || '');
    setSourceUrl(prop.sourceDetails?.sourceUrl || '');
    setIsModalOpen(true);
  };

  const handleToggleAmenity = (a: string) => {
    const canonical = normalizeAmenityName(a);
    setAmenities((prev) =>
      prev.includes(canonical) ? prev.filter((item) => item !== canonical) : [...prev, canonical]
    );
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || isSubmitting) return;

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const score = Number(communityScore);
      const resolvedSourceCategory: PropertySourceCategory = editingProperty?.isSample
        ? 'sample_dataset'
        : isAdmin
          ? sourceCategory
          : sourceCategory === 'agent_submitted'
            ? 'agent_submitted'
            : 'owner_submitted';

      const customList = customAmenitiesText
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
      const normalizedAmenities = normalizeAmenitiesList([...amenities, ...customList]);
      const normalizedCategory = normalizePropertyCategory(category) || category;

      const commonFields = {
        name,
        category: normalizedCategory,
        locality,
        location,
        rent: Number(rent),
        deposit: Number(deposit),
        distance: Number(distance),
        nearestHub,
        amenities: normalizedAmenities,
        transport: {
          ...(editingProperty?.transport || { cabsAvailability: 'High' as const }),
          metroConnectivity,
          nearestMetroStation: nearestMetroStation || 'Nearest Corridor Station',
          distanceToMetroKm: Number(distanceToMetroKm),
          busStopProximity,
          cabsAvailability: editingProperty?.transport?.cabsAvailability || ('High' as const),
        },
        communityScore: score,
        communityBreakdown: {
          safetyAndLighting: Math.min(100, Math.round(score * 1.02)),
          walkabilityAndTransit: Math.min(100, Math.round(score * 0.98)),
          socialAndDining: Math.min(100, Math.round(score * 1.01)),
          civicInfrastructure: Math.min(100, Math.round(score * 0.96)),
          noiseAndCleanliness: Math.min(100, Math.round(score * 0.99)),
        },
        specs: {
          areaSqFt: Number(areaSqFt),
          occupancyOrType,
          furnishing,
          transactionType,
          marketplaceCategory,
          salePriceInr:
            transactionType === 'Buy' && Number(salePriceInr) > 0
              ? Number(salePriceInr)
              : null,
          pricePerSqFt:
            transactionType === 'Buy' && Number(salePriceInr) > 0 && Number(areaSqFt) > 0
              ? Math.round(Number(salePriceInr) / Number(areaSqFt))
              : null,
          plotDimensions: plotDimensions.trim() || null,
          galleryImages: galleryImagesText
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean),
          providerType: user?.providerAccountType || editingProperty?.specs?.providerType,
          ...(panoramaImageUrl.trim() &&
          (panoramaImageUrl.trim().startsWith('/') ||
            panoramaImageUrl.trim().startsWith('https://') ||
            panoramaImageUrl.trim().startsWith('http://'))
            ? {
                virtualTour: {
                  hasPanorama: true,
                  isSampleMedia: Boolean(editingProperty?.isSample),
                  label: editingProperty?.isSample
                    ? 'Demonstration Tour (Sample Media)'
                    : 'Owner-Submitted Media (Unverified)',
                  scenes: [
                    {
                      id: 'listing-pano-1',
                      title: `${name.trim() || 'Listing'} 360° Walkthrough`,
                      caption: editingProperty?.isSample
                        ? 'Demonstration Tour (Sample Media)'
                        : 'Owner-Submitted Media (Unverified)',
                      imageUrl: panoramaImageUrl.trim(),
                      isPanorama: true,
                      defaultYaw: 0,
                    },
                  ],
                },
              }
            : {}),
        },
        sourceDetails: {
          sourceCategory: resolvedSourceCategory,
          sourceName:
            sourceName.trim() ||
            (resolvedSourceCategory === 'sample_dataset'
              ? SOURCE_CATEGORY_LABELS.sample_dataset
              : user?.organizationOrCollege?.trim() ||
                user?.fullName ||
                SOURCE_CATEGORY_LABELS[resolvedSourceCategory]),
          referenceOrReraId: referenceOrReraId.trim() || undefined,
          sourceUrl: sourceUrl.trim() || undefined,
        },
        description,
        imageUrl,
      };

      if (editingProperty) {
        const updatePayload: Partial<Property> = {
          ...commonFields,
          ...(isAdmin ? { verificationStatus } : {}),
        };
        const updated = await updatePropertyViaApi(authFetch, editingProperty.id, updatePayload);
        setManagedProperties((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
        showToast(`Updated "${updated.name}" successfully.`);
      } else {
        const isCreatingSample = isAdmin && sourceCategory === 'sample_dataset';
        const created = await createPropertyViaApi(authFetch, {
          ...commonFields,
          ...(isAdmin ? { isSample: isCreatingSample } : {}),
          verificationStatus: isAdmin
            ? isCreatingSample && verificationStatus === 'Verified'
              ? 'Academic Dataset'
              : verificationStatus
            : 'Pending Audit',
          coordinates: [
            12.9716 + (Math.random() - 0.5) * 0.1,
            77.5946 + (Math.random() - 0.5) * 0.1,
          ],
        });
        setManagedProperties((prev) => [created, ...prev]);
        showToast(
          isAdmin
            ? `Created "${created.name}" (${created.id}).`
            : `Submitted "${created.name}" (${created.id}) for Admin approval.`
        );
      }

      setIsModalOpen(false);
      await onPublicPropertiesRefresh?.();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to save listing.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    setErrorMessage(null);
    try {
      await deletePropertyViaApi(authFetch, id);
      setManagedProperties((prev) => prev.filter((p) => p.id !== id));
      setConfirmDeleteId(null);
      showToast('Property removed successfully.');
      await onPublicPropertiesRefresh?.();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to delete property.');
      setConfirmDeleteId(null);
    }
  };

  const handleAdminDecision = async (
    id: string,
    decision: AdminVerificationClientDecision,
    explicitStatus?: VerificationStatus,
    customNotes?: string,
    publishOnApprove = true
  ) => {
    setErrorMessage(null);
    const defaultNote =
      decision === 'approve'
        ? publishOnApprove
          ? 'Approved and published via Admin Management Portal'
          : 'Approved (kept unpublished) via Admin Management Portal'
        : decision === 'publish'
          ? 'Published to public search by Admin'
          : decision === 'unpublish'
            ? 'Unpublished from public search by Admin'
            : `Updated via Admin Management Portal (${decision})`;

    try {
      const updated = await verifyPropertyViaApi(
        authFetch,
        id,
        decision,
        customNotes?.trim() || defaultNote,
        explicitStatus,
        publishOnApprove
      );
      setManagedProperties((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      await onPublicPropertiesRefresh?.();
      showToast(
        decision === 'approve'
          ? publishOnApprove
            ? `Approved & published "${updated.name}".`
            : `Approved "${updated.name}" (kept unpublished).`
          : decision === 'reject'
            ? `Rejected "${updated.name}" from public catalog.`
            : decision === 'publish'
              ? `Published "${updated.name}" to public search.`
              : decision === 'unpublish'
                ? `Unpublished "${updated.name}" from public search.`
                : decision === 'changes_requested'
                  ? `Requested changes for "${updated.name}".`
                  : `Moved "${updated.name}" back to Pending Audit.`
      );
    } catch (err: any) {
      setErrorMessage(err?.message || 'Verification update failed.');
    }
  };

  const openModerationModal = (
    prop: Property,
    decision: 'approve' | 'reject' | 'changes_requested' | 'publish' | 'unpublish'
  ) => {
    const info = getPropertySourceInfo(prop);
    setAuditModalError(null);
    setAuditActionProp({ prop, decision });
    setAuditPublishOnApprove(!prop.isPrivate);
    if (decision === 'approve') {
      setAuditNotes(
        info.isSample
          ? 'Approved sample dataset record for public demo display.'
          : 'Verified listing details, locality, and owner submission.'
      );
    } else if (decision === 'publish') {
      setAuditNotes('Published approved listing to public search.');
    } else if (decision === 'unpublish') {
      setAuditNotes('Temporarily unpublished from public search while keeping approval.');
    } else {
      setAuditNotes('');
    }
  };

  const handleOpenAuditLogs = async (prop: Property) => {
    setAuditModalProp(prop);
    setAuditLogs([]);
    setAuditLogsError(null);
    setIsLoadingLogs(true);
    try {
      const logs = await fetchVerificationLogsFromApi(authFetch, prop.id);
      setAuditLogs(sortAuditLogsNewestFirst(logs));
    } catch (err: any) {
      setAuditLogsError(err?.message || 'Unable to load verification audit logs.');
    } finally {
      setIsLoadingLogs(false);
    }
  };

  const handleEnquiryStatusChange = async (
    enquiryId: string,
    status: 'open' | 'responded' | 'closed'
  ) => {
    try {
      const updated = await updateEnquiryStatusViaApi(authFetch, enquiryId, status);
      setEnquiries((prev) => prev.map((e) => (e.id === updated.id ? { ...e, status: updated.status } : e)));
      showToast(`Enquiry marked as ${status}.`);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed updating enquiry status.');
    }
  };

  const handleUserVerificationToggle = async (
    targetId: string,
    role: 'user' | 'owner' | 'admin',
    nextVerified: boolean
  ) => {
    try {
      const updated = await updateAdminUserRoleViaApi(authFetch, targetId, role, nextVerified);
      setAdminUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      showToast(`Updated account settings for ${updated.fullName}.`);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed updating account.');
    }
  };

  const handleFeedbackReviewUpdate = async (
    feedbackId: string,
    status: UserFeedbackItem['status']
  ) => {
    try {
      const updated = await reviewUserFeedbackViaApi(authFetch, feedbackId, {
        status,
        adminNotes: feedbackNotesDraft[feedbackId] || '',
      });
      setFeedbackList((prev) =>
        prev.map((item) =>
          item.id === updated.id
            ? {
                ...item,
                status: updated.status,
                adminNotes: updated.adminNotes,
                reviewedBy: updated.reviewedBy,
                reviewedAt: updated.reviewedAt,
              }
            : item
        )
      );
      showToast(`Feedback marked as ${status.replace('_', ' ')}.`);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed updating feedback review.');
    }
  };

  const handleRunMigration = async () => {
    setIsRunningMigration(true);
    setErrorMessage(null);
    try {
      const report = await triggerDbMigrationFromApi(authFetch);
      setMigrationReport(report);
      await loadDatabaseConsole();
      await loadManagedProperties();
      await onPublicPropertiesRefresh?.();
      if (report.executed) {
        showToast(
          `Migration completed (${report.usersInserted} users, ${report.propertiesInserted} properties synced).`
        );
      } else {
        setErrorMessage(report.reason || 'Schema not ready yet in Supabase.');
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Migration trigger failed.');
    } finally {
      setIsRunningMigration(false);
    }
  };

  const activeMigrationScript =
    migrationScripts.find((m) => m.filename === selectedMigrationFilename)?.sql || migrationSql;

  const handleCopySql = async () => {
    if (!activeMigrationScript) return;
    try {
      await navigator.clipboard.writeText(activeMigrationScript);
      setSqlCopied(true);
      setTimeout(() => setSqlCopied(false), 2500);
    } catch {
      setErrorMessage('Clipboard access denied. Select and copy the SQL text manually below.');
    }
  };

  const handleResetData = async () => {
    setErrorMessage(null);
    try {
      const updatedList = await resetDemoPropertiesViaApi(authFetch);
      setManagedProperties(updatedList);
      setConfirmResetOpen(false);
      await onPublicPropertiesRefresh?.();
      showToast('Missing Bengaluru sample entries restored without overwriting custom listings.');
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to reset sample dataset.');
      setConfirmResetOpen(false);
    }
  };

  const moderationCounts = useMemo(
    () => computeAdminModerationCounts(managedProperties),
    [managedProperties]
  );

  const filteredManagedProperties = useMemo(() => {
    const sorted = sortPropertiesForAdminModeration(managedProperties);
    if (!isAdmin && moderationStatusFilter === 'all' && moderationSourceFilter === 'all' && !listingSearchQuery.trim()) {
      return sorted;
    }
    return sorted.filter((p) =>
      matchesAdminModerationFilters(
        p,
        moderationStatusFilter,
        moderationSourceFilter,
        listingSearchQuery
      )
    );
  }, [
    managedProperties,
    isAdmin,
    moderationStatusFilter,
    moderationSourceFilter,
    listingSearchQuery,
  ]);

  const displayedProperties = useMemo(
    () => filteredManagedProperties.slice(0, visibleRowLimit),
    [filteredManagedProperties, visibleRowLimit]
  );

  const renderApprovalBadge = (prop: Property) => {
    const c = classifyModerationProperty(prop);
    if (c.isHistorical) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-300">
          <Clock className="w-3 h-3" />
          Historical Archive (Unpublished)
        </span>
      );
    }
    if (c.isPublishedPublicly) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
          <CheckCircle2 className="w-3 h-3" />
          Published
        </span>
      );
    }
    if (c.isApproved) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-sky-50 text-sky-800 border border-sky-200">
          <EyeOff className="w-3 h-3" />
          Approved (Unpublished)
        </span>
      );
    }
    if (c.isRejected) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
          <XCircle className="w-3 h-3" />
          Rejected
        </span>
      );
    }
    if (prop.approvalStatus === 'changes_requested') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
          <AlertTriangle className="w-3 h-3" />
          Changes Requested
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
        <Clock className="w-3 h-3" />
        Pending Review
      </span>
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 pb-16">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <SlidersHorizontal className="w-6 h-6 text-[#144234]" />
            <span>
              {isAdmin ? 'Admin Moderation & Property Dataset' : 'Owner Property Listing Portal'}
            </span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {isAdmin
              ? 'Review pending Bengaluru listings, approve/reject publications, and manage catalog records'
              : 'Create and manage your own Bengaluru property listings. New submissions require Admin approval before public search.'}
          </p>
        </div>

        <div className="flex items-center gap-3">
          {isAdmin && (
            <button
              onClick={() => setConfirmResetOpen(true)}
              className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl transition-colors flex items-center gap-1.5 shadow-2xs"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restore Sample Entries</span>
            </button>
          )}

          <button
            onClick={handleOpenCreate}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#144234] hover:bg-[#1B5441] rounded-xl transition-colors flex items-center gap-1.5 shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Add Property Listing</span>
          </button>
        </div>
      </div>

      {/* Role Sub-Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveSection('listings')}
          className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
            activeSection === 'listings'
              ? 'bg-[#144234] text-white shadow-xs'
              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>{isAdmin ? 'Listings & Moderation' : 'My Listings'}</span>
          <span className="px-1.5 py-0.2 rounded bg-black/10 text-[10px] font-mono">
            {managedProperties.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSection('enquiries')}
          className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
            activeSection === 'enquiries'
              ? 'bg-[#144234] text-white shadow-xs'
              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5" />
          <span>Enquiries Inbox</span>
          <span className="px-1.5 py-0.2 rounded bg-black/10 text-[10px] font-mono">
            {enquiries.length}
          </span>
        </button>

        {isAdmin && (
          <>
            <button
              type="button"
              onClick={() => setActiveSection('genuine_import')}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                activeSection === 'genuine_import'
                  ? 'bg-[#144234] text-white shadow-xs'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Genuine CSV Import</span>
              {dbStatus?.genuineProperties && (
                <span className="px-1.5 py-0.2 rounded bg-black/10 text-[10px] font-mono">
                  {dbStatus.genuineProperties.totalCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveSection('feedback')}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                activeSection === 'feedback'
                  ? 'bg-[#144234] text-white shadow-xs'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>User Feedback</span>
              <span className="px-1.5 py-0.2 rounded bg-black/10 text-[10px] font-mono">
                {feedbackList.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSection('users')}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                activeSection === 'users'
                  ? 'bg-[#144234] text-white shadow-xs'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Owner & User Verification</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSection('platform_analytics')}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                activeSection === 'platform_analytics'
                  ? 'bg-[#144234] text-white shadow-xs'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Platform Analytics</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSection('database')}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                activeSection === 'database'
                  ? 'bg-[#144234] text-white shadow-xs'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              <span>Supabase & DB Setup</span>
              {dbStatus && (
                <span
                  className={`w-2 h-2 rounded-full ${
                    dbStatus.schemaReady ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
              )}
            </button>
          </>
        )}
      </div>

      {/* Feedback Toasts */}
      {statusMessage && (
        <div className="p-3 bg-emerald-50 text-emerald-900 text-xs font-medium rounded-xl border border-emerald-200 flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="p-3 bg-rose-50 text-rose-900 text-xs font-medium rounded-xl border border-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Main Table of Properties */}
      {activeSection === 'listings' && (
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                {isAdmin
                  ? `Listings & Moderation Queue (${managedProperties.length} Total Records)`
                  : `Your Submitted Listings (${managedProperties.length})`}
              </span>
              {isAdmin && (
                <p className="text-[11px] text-slate-500 mt-0.5">
                  <strong className="text-amber-800">
                    {moderationCounts.providerPendingCount} provider awaiting review
                  </strong>{' '}
                  · {moderationCounts.publishedCount} published · {moderationCounts.verifiedCount} verified ·{' '}
                  {moderationCounts.rejectedCount} rejected · {moderationCounts.sampleCount} sample/demo ·{' '}
                  {moderationCounts.historicalCount} historical 2022 archive (read-only)
                </p>
              )}
            </div>
            <span className="text-xs text-slate-400">
              {isAdmin ? 'Admin Verification & Publication Control' : 'Owner-Isolated Access'}
            </span>
          </div>

          {/* Filter Bar */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Moderation status filters">
              {(
                [
                  { id: 'all', label: 'All Listings', count: moderationCounts.allCount },
                  { id: 'pending', label: 'Pending Review', count: moderationCounts.pendingReviewCount },
                  { id: 'approved', label: 'Approved', count: moderationCounts.approvedCount },
                  { id: 'rejected', label: 'Rejected', count: moderationCounts.rejectedCount },
                  { id: 'published', label: 'Published', count: moderationCounts.publishedCount },
                  { id: 'unpublished', label: 'Unpublished', count: moderationCounts.unpublishedCount },
                ] as Array<{ id: AdminModerationStatusFilter; label: string; count: number }>
              ).map((tab) => {
                const isActive = moderationStatusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setModerationStatusFilter(tab.id);
                      setVisibleRowLimit(75);
                    }}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors flex items-center gap-1.5 border ${
                      isActive
                        ? 'bg-[#144234] text-white border-[#144234]'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`font-mono text-[10px] px-1 rounded ${
                        isActive ? 'bg-white/20 text-white' : 'bg-white text-slate-600'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isAdmin && (
                <select
                  aria-label="Filter by data source"
                  value={moderationSourceFilter}
                  onChange={(e) => {
                    setModerationSourceFilter(e.target.value as AdminModerationSourceFilter);
                    setVisibleRowLimit(75);
                  }}
                  className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-medium text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#144234]"
                >
                  <option value="all">All Sources ({moderationCounts.allCount})</option>
                  <option value="provider">
                    Provider Submitted ({moderationCounts.providerTotalCount})
                  </option>
                  <option value="sample">Sample / Demo ({moderationCounts.sampleCount})</option>
                  <option value="historical">
                    Historical 2022 CSV ({moderationCounts.historicalCount})
                  </option>
                </select>
              )}

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={listingSearchQuery}
                  onChange={(e) => setListingSearchQuery(e.target.value)}
                  placeholder="Search ID, title, locality..."
                  className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 bg-white w-52 focus:outline-none focus:ring-1 focus:ring-[#144234]"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          {isLoadingList ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Loading property records...
            </div>
          ) : managedProperties.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 space-y-2">
              <p>You have not submitted any property listings yet.</p>
              <button
                type="button"
                onClick={handleOpenCreate}
                className="text-[#144234] font-semibold underline"
              >
                Create your first Bengaluru listing
              </button>
            </div>
          ) : filteredManagedProperties.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 space-y-2">
              <p>No listings match the selected status or source filter.</p>
              <button
                type="button"
                onClick={() => {
                  setModerationStatusFilter('all');
                  setModerationSourceFilter('all');
                  setListingSearchQuery('');
                }}
                className="text-[#144234] font-semibold underline"
              >
                Reset moderation filters
              </button>
            </div>
          ) : (
            <>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-semibold uppercase text-[11px]">
                  <th className="py-3 px-4">Property</th>
                  <th className="py-3 px-4">Category &amp; Locality</th>
                  <th className="py-3 px-4">Price &amp; Score</th>
                  <th className="py-3 px-4">Data Source</th>
                  <th className="py-3 px-4">Status &amp; Verification</th>
                  <th className="py-3 px-4 text-right sticky right-0 bg-slate-50 border-l border-slate-200">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedProperties.map((p) => {
                  const sourceInfo = getPropertySourceInfo(p);
                  const mod = classifyModerationProperty(p);
                  const priceInfo = getDisplayPriceInfo(p);
                  const mktSegment = resolveMarketplaceCategory(p);
                  const viewCount = viewCountsById[p.id] ?? 0;
                  const enqCount = enquiries.filter((e) => e.propertyId === p.id).length;
                  return (
                  <tr key={p.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3 px-4 max-w-[260px]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectProperty(p)}
                          className="font-bold text-slate-900 hover:text-[#144234] text-left"
                        >
                          {p.name}
                        </button>
                        {mod.isSample && (
                          <span className="text-[9px] bg-amber-100 text-amber-900 px-1.5 py-0.2 rounded font-semibold uppercase">
                            Sample
                          </span>
                        )}
                        {mod.isHistorical && (
                          <span className="text-[9px] bg-slate-100 text-slate-700 px-1.5 py-0.2 rounded font-semibold uppercase">
                            2022 CSV
                          </span>
                        )}
                        {mod.isProviderListing && (
                          <span className="text-[9px] bg-emerald-50 text-emerald-800 border border-emerald-200 px-1.5 py-0.2 rounded font-semibold uppercase">
                            Provider
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono">ID: {p.id}</div>
                      {mod.rejectionReason && (
                        <div className="mt-1.5 text-[11px] text-rose-800 bg-rose-50 border border-rose-200 rounded-md px-2 py-1">
                          <span className="font-semibold">Rejection reason:</span> {mod.rejectionReason}
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="text-slate-800 font-semibold flex items-center gap-1.5">
                        <span>{p.category}</span>
                        <span
                          className={`text-[9px] px-1.5 py-0.2 rounded font-bold uppercase ${
                            priceInfo.transactionType === 'Buy'
                              ? 'bg-sky-50 text-sky-800 border border-sky-200'
                              : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          }`}
                        >
                          {priceInfo.transactionType}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600">{p.locality}</div>
                      <div className="text-[10px] text-slate-400">{mktSegment}</div>
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-mono font-bold text-[#144234]">
                        {priceInfo.formattedPrimary}
                      </div>
                      {priceInfo.pricePerSqFt && (
                        <div className="text-[10px] text-slate-500 font-mono">
                          ₹{priceInfo.pricePerSqFt.toLocaleString('en-IN')}/sq.ft
                        </div>
                      )}
                      <div className="flex items-center gap-2 text-[10px] font-mono text-slate-600 mt-1">
                        <span>
                          Score:{' '}
                          {sourceInfo.communityDataUnknown ? 'Unknown' : `${p.communityScore}/100`}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span title="Recorded modal opens">{viewCount}v</span>
                        <span title="Submitted enquiries">{enqCount}e</span>
                      </div>
                    </td>

                    <td className="py-3 px-4">
                      <div className="space-y-0.5 max-w-[180px]">
                        <div className="text-[11px] font-semibold text-slate-800">
                          {sourceInfo.sourceLabel}
                        </div>
                        <div className="text-[10px] text-slate-500 truncate" title={sourceInfo.sourceName}>
                          {sourceInfo.sourceName}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Updated{' '}
                          {new Date(sourceInfo.lastUpdatedAt).toLocaleDateString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </div>
                      </div>
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="space-y-1">
                        <div>{renderApprovalBadge(p)}</div>
                        <div className="text-[11px] font-medium text-slate-700">
                          {sourceInfo.badgeLabel}
                        </div>
                      </div>
                    </td>

                    <td className="py-3 px-4 text-right sticky right-0 bg-white border-l border-slate-100 whitespace-nowrap">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectProperty(p)}
                          className="px-2 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md inline-flex items-center gap-1"
                          title="View full property details"
                        >
                          <Eye className="w-3 h-3" />
                          <span>View Details</span>
                        </button>

                        {isAdmin && mod.isEligibleForModeration && (
                          <>
                            {mod.canApprove && (
                              <button
                                type="button"
                                onClick={() => openModerationModal(p, 'approve')}
                                className="px-2 py-1 text-[11px] font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-md inline-flex items-center gap-1"
                                title={
                                  mod.isSample
                                    ? 'Approve sample demo listing'
                                    : 'Approve and publish listing'
                                }
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>{mod.isSample ? 'Approve Demo' : 'Approve Listing'}</span>
                              </button>
                            )}

                            {mod.canReject && (
                              <button
                                type="button"
                                onClick={() => openModerationModal(p, 'reject')}
                                className="px-2 py-1 text-[11px] font-semibold bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 rounded-md inline-flex items-center gap-1"
                                title="Reject listing with required explanation"
                              >
                                <XCircle className="w-3 h-3" />
                                <span>Reject Listing</span>
                              </button>
                            )}

                            {mod.canTogglePublication && (
                              <button
                                type="button"
                                onClick={() =>
                                  openModerationModal(
                                    p,
                                    mod.isPublishedPublicly ? 'unpublish' : 'publish'
                                  )
                                }
                                className={`px-2 py-1 text-[11px] font-semibold rounded-md border inline-flex items-center gap-1 ${
                                  mod.isPublishedPublicly
                                    ? 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-200'
                                    : 'bg-sky-50 hover:bg-sky-100 text-sky-900 border-sky-200'
                                }`}
                                title={
                                  mod.isPublishedPublicly
                                    ? 'Unpublish from public search'
                                    : 'Publish approved listing to public search'
                                }
                              >
                                {mod.isPublishedPublicly ? (
                                  <>
                                    <EyeOff className="w-3 h-3" />
                                    <span>Unpublish</span>
                                  </>
                                ) : (
                                  <>
                                    <Globe className="w-3 h-3" />
                                    <span>Publish</span>
                                  </>
                                )}
                              </button>
                            )}
                          </>
                        )}

                        {isAdmin && mod.isHistorical && (
                          <span className="text-[10px] font-medium text-slate-500 px-1.5">
                            Archive (Read-only)
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => handleOpenAuditLogs(p)}
                          aria-label={`Audit History for ${p.name}`}
                          className="px-2 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 hover:text-[#144234] rounded-md inline-flex items-center gap-1 transition-colors"
                          title="View Verification Audit Trail (Audit History)"
                        >
                          <History className="w-3 h-3" />
                          <span>Audit History</span>
                        </button>

                        {!mod.isHistorical && (
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(p)}
                            className="p-1.5 text-slate-600 hover:text-[#144234] hover:bg-slate-100 rounded transition-colors"
                            title="Edit property"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {(!mod.isHistorical || isAdmin) && (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(p.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors"
                            title="Delete property"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>

            {filteredManagedProperties.length > displayedProperties.length && (
              <div className="p-3 border-t border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span>
                  Showing {displayedProperties.length} of {filteredManagedProperties.length} matching records
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setVisibleRowLimit((prev) => prev + 100)}
                    className="px-3 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold text-slate-800"
                  >
                    Load 100 more
                  </button>
                  <button
                    type="button"
                    onClick={() => setVisibleRowLimit(filteredManagedProperties.length)}
                    className="px-3 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold text-[#144234]"
                  >
                    Show all ({filteredManagedProperties.length})
                  </button>
                </div>
              </div>
            )}
            </>
          )}
        </div>
      </div>
      )}

      {/* Admin Genuine Property Collection & CSV Import Tab */}
      {activeSection === 'genuine_import' && isAdmin && (
        <GenuineCsvImportPanel
          onSelectProperty={onSelectProperty}
          onStatusToast={showToast}
          onErrorToast={(msg) => setErrorMessage(msg)}
          onPublicPropertiesRefresh={async () => {
            await onPublicPropertiesRefresh?.();
            await loadDatabaseConsole();
          }}
        />
      )}

      {/* Enquiries Inbox Tab */}
      {activeSection === 'enquiries' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
              Property Enquiries Received ({enquiries.length})
            </span>
            <button
              type="button"
              onClick={loadEnquiries}
              className="text-xs text-[#144234] font-semibold hover:underline flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Refresh</span>
            </button>
          </div>
          {isLoadingEnquiries ? (
            <div className="p-8 text-center text-xs text-slate-500">Loading enquiries...</div>
          ) : enquiries.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No enquiries have been submitted yet for your visible properties.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {enquiries.map((enq) => (
                <div key={enq.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900">{enq.senderName}</span>
                      <span className="text-slate-500 font-mono">{enq.senderEmail}</span>
                      {enq.senderPhone && (
                        <span className="text-slate-500 font-mono">· {enq.senderPhone}</span>
                      )}
                    </div>
                    <div className="text-[11px] font-semibold text-[#144234]">
                      Listing: {enq.propertyName || enq.propertyId} ({enq.propertyLocality || enq.propertyId})
                    </div>
                    <p className="text-slate-600 bg-slate-50 p-2 rounded-lg border border-slate-200/60">
                      {enq.message}
                    </p>
                    <div className="text-[10px] text-slate-400">
                      Submitted {new Date(enq.createdAt).toLocaleString('en-IN')}
                    </div>
                  </div>
                  <div className="shrink-0">
                    <select
                      value={enq.status}
                      onChange={(e) =>
                        handleEnquiryStatusChange(
                          enq.id,
                          e.target.value as 'open' | 'responded' | 'closed'
                        )
                      }
                      className="text-xs p-2 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800"
                    >
                      <option value="open">Open</option>
                      <option value="responded">Responded</option>
                      <option value="closed">Closed</option>
                    </select>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Admin User Feedback & Listing Reports Review Tab */}
      {activeSection === 'feedback' && isAdmin && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
              Submitted User Feedback &amp; Reports ({feedbackList.length})
            </span>
            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setFeedbackFilterMode('all')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                    feedbackFilterMode === 'all'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All ({feedbackList.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFeedbackFilterMode('reports')}
                  className={`px-2.5 py-1 rounded-md font-semibold flex items-center gap-1 transition-colors ${
                    feedbackFilterMode === 'reports'
                      ? 'bg-white text-rose-800 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Flag className="w-3 h-3" />
                  <span>
                    Reports (
                    {
                      feedbackList.filter((fb) =>
                        /reported listing|listing report/i.test(fb.message)
                      ).length
                    }
                    )
                  </span>
                </button>
              </div>
              <button
                type="button"
                onClick={loadAdminFeedback}
                className="text-xs text-[#144234] font-semibold hover:underline flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Refresh</span>
              </button>
            </div>
          </div>
          {isLoadingFeedback ? (
            <div className="p-8 text-center text-xs text-slate-500">Loading user feedback...</div>
          ) : feedbackList.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No user feedback entries submitted yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {feedbackList
                .filter((fb) =>
                  feedbackFilterMode === 'reports'
                    ? /reported listing|listing report/i.test(fb.message)
                    : true
                )
                .map((fb) => {
                  const isReport = /reported listing|listing report/i.test(fb.message);
                  return (
                <div key={fb.id} className="p-4 space-y-3 text-xs">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900">{fb.userName || fb.userId}</span>
                      {fb.userEmail && (
                        <span className="text-slate-500 font-mono">{fb.userEmail}</span>
                      )}
                      {isReport && (
                        <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200 font-bold text-[10px] uppercase inline-flex items-center gap-1">
                          <Flag className="w-2.5 h-2.5" />
                          Listing Report
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold capitalize text-[11px]">
                        {fb.category.replace(/_/g, ' ')}
                      </span>
                      {fb.rating !== null && (
                        <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 font-semibold text-[11px]">
                          Rating: {fb.rating}/5
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] text-slate-400 font-mono">
                      Submitted {new Date(fb.submittedAt).toLocaleString('en-IN')}
                    </span>
                  </div>

                  {fb.propertyName && (
                    <div className="text-[11px] font-semibold text-[#144234]">
                      Listing: {fb.propertyName} ({fb.propertyId})
                    </div>
                  )}

                  <p className="text-slate-700 bg-slate-50 p-2.5 rounded-lg border border-slate-200/70">
                    {fb.message}
                  </p>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <input
                      type="text"
                      value={feedbackNotesDraft[fb.id] ?? fb.adminNotes ?? ''}
                      onChange={(e) =>
                        setFeedbackNotesDraft((prev) => ({
                          ...prev,
                          [fb.id]: e.target.value,
                        }))
                      }
                      placeholder="Optional admin resolution note visible to submitter..."
                      className="flex-1 p-2 rounded-lg border border-slate-300 text-xs"
                    />
                    <select
                      value={fb.status}
                      onChange={(e) =>
                        handleFeedbackReviewUpdate(
                          fb.id,
                          e.target.value as UserFeedbackItem['status']
                        )
                      }
                      className="p-2 rounded-lg border border-slate-300 bg-white font-semibold text-xs text-slate-800"
                    >
                      <option value="submitted">Submitted</option>
                      <option value="in_review">In Review</option>
                      <option value="resolved">Resolved</option>
                      <option value="archived">Archived</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => handleFeedbackReviewUpdate(fb.id, fb.status)}
                      className="px-3 py-2 rounded-lg bg-[#144234] hover:bg-[#1B5441] text-white font-semibold text-xs"
                    >
                      Save Review
                    </button>
                  </div>
                </div>
                  );
                })}
            </div>
          )}
        </div>
      )}

      {/* Admin Owner & User Verification Tab */}
      {activeSection === 'users' && isAdmin && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
              Registered Users & Owner Accounts ({adminUsers.length})
            </span>
            <button
              type="button"
              onClick={loadAdminUsers}
              className="text-xs text-[#144234] font-semibold hover:underline flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Refresh</span>
            </button>
          </div>
          {isLoadingUsers ? (
            <div className="p-8 text-center text-xs text-slate-500">Loading user directory...</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-semibold uppercase text-[11px]">
                    <th className="py-3 px-4">Account</th>
                    <th className="py-3 px-4">Persona / Org</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Owner Verification</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {adminUsers.map((u) => {
                    const isSelf = u.id === user?.id;
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/50">
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{u.fullName}</div>
                          <div className="text-[11px] text-slate-500 font-mono">{u.email}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-600">
                          <div>{u.persona}</div>
                          {u.organizationOrCollege && (
                            <div className="text-[11px] text-slate-400">{u.organizationOrCollege}</div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <select
                            disabled={isSelf}
                            value={u.role}
                            onChange={(e) =>
                              handleUserVerificationToggle(
                                u.id,
                                e.target.value as 'user' | 'owner' | 'admin',
                                u.isVerified
                              )
                            }
                            className="p-1.5 rounded border border-slate-300 bg-white text-xs font-medium disabled:opacity-60"
                          >
                            <option value="user">user</option>
                            <option value="owner">owner</option>
                            <option value="admin">admin</option>
                          </select>
                        </td>
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            disabled={isSelf}
                            onClick={() => handleUserVerificationToggle(u.id, u.role, !u.isVerified)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold disabled:opacity-50 ${
                              u.isVerified
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border border-amber-200'
                            }`}
                          >
                            {u.isVerified ? 'Verified Account' : 'Mark Verified'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Admin Supabase & DB Setup Console */}
      {activeSection === 'database' && isAdmin && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Database className="w-4 h-4 text-[#144234]" />
                <span>Supabase PostgreSQL Connection & Schema Migration</span>
              </h2>
              <p className="text-slate-500 mt-0.5">
                Inspect live database status, apply SQL migrations (<span className="font-mono">001</span>–<span className="font-mono">005</span>), and migrate Phase 1 &amp; Bengaluru sample records.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={loadDatabaseConsole}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Check Status</span>
              </button>
              <button
                type="button"
                onClick={handleRunMigration}
                disabled={isRunningMigration}
                className="px-3.5 py-1.5 rounded-lg bg-[#144234] hover:bg-[#1B5441] disabled:opacity-60 text-white font-semibold flex items-center gap-1.5"
              >
                <Database className="w-3.5 h-3.5" />
                <span>{isRunningMigration ? 'Running Migration...' : 'Run Phase 2 Migration'}</span>
              </button>
            </div>
          </div>

          {dbStatus && (
            <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[10px] uppercase text-slate-400 font-semibold">Storage Mode</div>
                <div className="font-bold text-slate-900 mt-0.5">{dbStatus.mode}</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[10px] uppercase text-slate-400 font-semibold">API Connectivity</div>
                <div className={`font-bold mt-0.5 ${dbStatus.connected ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {dbStatus.connected ? 'Connected' : 'Disconnected'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[10px] uppercase text-slate-400 font-semibold">Phase 2 Tables</div>
                <div className={`font-bold mt-0.5 ${dbStatus.schemaReady ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {dbStatus.schemaReady ? 'Ready' : 'Not Created Yet'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[10px] uppercase text-slate-400 font-semibold">Genuine CSV Table (003)</div>
                <div
                  className={`font-bold mt-0.5 ${
                    dbStatus.genuineProperties?.tableReady ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {dbStatus.genuineProperties?.tableReady ? 'Ready' : 'Pending 003 SQL'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[10px] uppercase text-slate-400 font-semibold">Prefs &amp; Metrics (005)</div>
                <div
                  className={`font-bold mt-0.5 ${
                    dbStatus.preferencesPersistence?.tablesReady ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {dbStatus.preferencesPersistence?.tablesReady ? 'Ready' : 'Pending 005 SQL'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[10px] uppercase text-slate-400 font-semibold">Session Store</div>
                <div className="font-bold text-slate-900 mt-0.5">{dbStatus.sessionStore}</div>
              </div>
            </div>
          )}

          {dbStatus && !dbStatus.schemaReady && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 space-y-1.5">
              <div className="font-bold">Action Needed in Supabase SQL Editor</div>
              <p>
                Live diagnostic: <span className="font-mono">{dbStatus.reason || 'Schema tables missing'}</span>. Copy the SQL script below, run it once in your Supabase Dashboard SQL Editor, then click <strong>Run Phase 2 Migration</strong>.
              </p>
            </div>
          )}

          {dbStatus && dbStatus.schemaReady && dbStatus.preferencesPersistence && !dbStatus.preferencesPersistence.tablesReady && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 space-y-1.5">
              <div className="font-bold">Migration 005 Pending in Supabase SQL Editor</div>
              <p>
                Core authentication and listings are active, but onboarding preferences, saved watchlists, provider account types, and property view counts require running <span className="font-mono">005_user_preferences_and_metrics.sql</span> (select it in the script dropdown below and execute it in your Supabase SQL Editor).
              </p>
            </div>
          )}

          {migrationReport && (
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1 font-mono text-[11px]">
              <div className="font-bold text-slate-800 font-sans text-xs">Latest Migration Report</div>
              <div>Executed: {String(migrationReport.executed)} | Schema Bootstrapped: {String(Boolean(migrationReport.schemaBootstrapped))}</div>
              <div>Users Inserted: {migrationReport.usersInserted} (Skipped: {migrationReport.usersSkippedExisting})</div>
              <div>Properties Inserted: {migrationReport.propertiesInserted} (Skipped: {migrationReport.propertiesSkippedExisting})</div>
              {migrationReport.reason && <div className="text-amber-800">Note: {migrationReport.reason}</div>}
            </div>
          )}

          {(migrationSql || migrationScripts.length > 0) && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-slate-800">
                    supabase/migrations/{selectedMigrationFilename}
                  </span>
                  {migrationScripts.length > 1 && (
                    <select
                      aria-label="Select SQL migration script"
                      value={selectedMigrationFilename}
                      onChange={(e) => {
                        setSelectedMigrationFilename(e.target.value);
                        setSqlCopied(false);
                      }}
                      className="text-[11px] px-2 py-1 rounded-lg border border-slate-300 bg-white font-mono text-slate-800"
                    >
                      {migrationScripts.map((script) => (
                        <option key={script.filename} value={script.filename}>
                          {script.filename}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleCopySql}
                  className="px-3 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{sqlCopied ? 'Copied SQL!' : 'Copy SQL for Supabase'}</span>
                </button>
              </div>
              <pre className="p-3 rounded-xl bg-slate-900 text-slate-100 overflow-x-auto max-h-64 text-[11px] font-mono">
                {activeMigrationScript}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* Admin Platform Analytics Console */}
      {activeSection === 'platform_analytics' && isAdmin && (
        <div className="space-y-5 text-xs">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#144234]" />
                <span>Platform Operations &amp; Catalog Governance Console</span>
              </h2>
              <p className="text-slate-500 mt-0.5">
                Live operational metrics computed directly from registered accounts, published listings, view events, enquiries, and moderation reports.
              </p>
            </div>
            <button
              type="button"
              onClick={loadPlatformAnalytics}
              disabled={isLoadingAnalytics}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingAnalytics ? 'animate-spin' : ''}`} />
              <span>Refresh Metrics</span>
            </button>
          </div>

          {isLoadingAnalytics && !platformAnalytics ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500">
              Loading platform analytics...
            </div>
          ) : platformAnalytics ? (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="bg-white rounded-xl border border-slate-200 p-4">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Registered Users
                  </div>
                  <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1">
                    {platformAnalytics.users.total}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    {platformAnalytics.users.seekers} seekers ({platformAnalytics.users.onboardedSeekers} onboarded) · {platformAnalytics.users.providers} providers
                  </div>
                </div>

                <div className="bg-white rounded-xl border border-slate-200 p-4">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Active Catalog Breakdown
                  </div>
                  <div className="text-2xl font-bold text-[#144234] font-mono tabular-nums mt-1">
                    {platformAnalytics.listings.publishedCount}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    {platformAnalytics.listings.buyCount} Buy · {platformAnalytics.listings.rentCount} Rent · {platformAnalytics.listings.pendingApprovalCount} Pending
                  </div>
                </div>

                <div className="bg-white rounded-xl border border-slate-200 p-4">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Data Provenance &amp; Freshness
                  </div>
                  <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1">
                    {platformAnalytics.listings.verifiedRealCount} Real / {platformAnalytics.listings.sampleCount} Sample
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    {platformAnalytics.listings.historicalArchivedCount} archived historical · {platformAnalytics.listings.staleCount} stale (&gt;45d)
                  </div>
                </div>

                <div className="bg-white rounded-xl border border-slate-200 p-4">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Enquiries &amp; Open Reports
                  </div>
                  <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1">
                    {platformAnalytics.engagement.totalEnquiries} Enquiries
                  </div>
                  <div className="text-[11px] text-rose-700 font-semibold mt-1">
                    {platformAnalytics.engagement.openReportsCount} open listing report(s) ({platformAnalytics.engagement.reportedListingCount} total)
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Listings by Marketplace Segment
                  </h3>
                  <div className="space-y-2">
                    {Object.entries(platformAnalytics.listings.marketplaceBreakdown).map(
                      ([segment, count]) => (
                        <div
                          key={segment}
                          className="flex items-center justify-between py-1.5 border-b border-slate-100 last:border-0"
                        >
                          <span className="font-medium text-slate-800">{segment}</span>
                          <span className="font-mono font-bold text-[#144234] tabular-nums">
                            {count}
                          </span>
                        </div>
                      )
                    )}
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Most Viewed Active Listings
                  </h3>
                  {Object.keys(platformAnalytics.engagement.viewsByPropertyId).length === 0 ? (
                    <p className="text-slate-500 py-4">
                      No property modal view events have been recorded yet in this session.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {Object.entries(platformAnalytics.engagement.viewsByPropertyId)
                        .sort((a, b) => b[1] - a[1])
                        .slice(0, 8)
                        .map(([propId, views]) => {
                          const matched = managedProperties.find((item) => item.id === propId);
                          return (
                            <div
                              key={propId}
                              className="flex items-center justify-between py-1.5 border-b border-slate-100 last:border-0"
                            >
                              <div className="min-w-0 pr-3">
                                <div className="font-semibold text-slate-900 truncate">
                                  {matched?.name || propId}
                                </div>
                                <div className="text-[10px] font-mono text-slate-400">
                                  {propId}
                                </div>
                              </div>
                              <span className="font-mono font-bold text-[#144234] tabular-nums shrink-0">
                                {views} view{views === 1 ? '' : 's'}
                              </span>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* Admin Moderation Confirmation Modal */}
      {auditActionProp && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-2xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200 space-y-4 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {auditActionProp.decision === 'approve'
                    ? 'Confirm Listing Approval'
                    : auditActionProp.decision === 'reject'
                      ? 'Confirm Listing Rejection'
                      : auditActionProp.decision === 'publish'
                        ? 'Confirm Publication'
                        : auditActionProp.decision === 'unpublish'
                          ? 'Unpublish Listing'
                          : 'Request Listing Corrections'}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {auditActionProp.prop.name} · {auditActionProp.prop.locality} ({auditActionProp.prop.id})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAuditActionProp(null)}
                aria-label="Close moderation confirmation modal"
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {auditActionProp.prop.isSample && (
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px]">
                <strong>Sample Dataset Safeguard:</strong> Sample listings retain{' '}
                <span className="font-semibold">Demo Verified / Sample</span> status and are never
                marked as real-world Verified provider listings.
              </div>
            )}

            <div className="space-y-1">
              <label className="font-semibold text-slate-700 block">Action</label>
              <select
                value={auditActionProp.decision}
                onChange={(e) => {
                  setAuditModalError(null);
                  setAuditActionProp({
                    ...auditActionProp,
                    decision: e.target.value as
                      | 'approve'
                      | 'reject'
                      | 'changes_requested'
                      | 'publish'
                      | 'unpublish',
                  });
                }}
                className="w-full p-2 rounded-lg border border-slate-300 bg-white font-medium text-slate-800"
              >
                {auditActionProp.prop.approvalStatus !== 'approved' && (
                  <option value="approve">Approve Listing</option>
                )}
                {auditActionProp.prop.approvalStatus === 'approved' && (
                  <>
                    <option value="publish">Publish to Public Search</option>
                    <option value="unpublish">Unpublish (Keep Approved, Hide Publicly)</option>
                  </>
                )}
                <option value="changes_requested">Request Corrections (Keep Hidden)</option>
                <option value="reject">Reject Listing (Keep Unpublished)</option>
              </select>
            </div>

            {auditActionProp.decision === 'approve' && !auditActionProp.prop.isPrivate && (
              <label className="flex items-center gap-2 p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={auditPublishOnApprove}
                  onChange={(e) => setAuditPublishOnApprove(e.target.checked)}
                  className="rounded accent-[#144234]"
                />
                <span className="font-medium text-emerald-950">
                  Publish immediately to public search after approval
                </span>
              </label>
            )}

            {auditActionProp.decision === 'reject' && (
              <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-900 text-[11px]">
                Rejected listings remain <strong>unpublished</strong> and excluded from public search.
                The rejection explanation below is stored in the audit record and shown in management.
              </div>
            )}

            <div className="space-y-1">
              <label className="font-semibold text-slate-700 block">
                {auditActionProp.decision === 'reject'
                  ? 'Rejection Reason * (Required, min 5 characters)'
                  : 'Audit & Verification Notes'}
              </label>
              <textarea
                rows={3}
                required={auditActionProp.decision === 'reject'}
                value={auditNotes}
                onChange={(e) => {
                  setAuditNotes(e.target.value);
                  if (auditModalError) setAuditModalError(null);
                }}
                placeholder={
                  auditActionProp.decision === 'reject'
                    ? 'Explain why this listing is being rejected (e.g. unverified address, duplicate entry, missing ownership proof)...'
                    : 'Optional review notes for audit log...'
                }
                className="w-full p-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-1 focus:ring-[#144234]"
              />
            </div>

            {auditModalError && (
              <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 font-medium text-[11px]">
                {auditModalError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAuditActionProp(null)}
                className="px-3 py-1.5 text-slate-600 hover:bg-slate-100 rounded-lg font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = auditActionProp;
                  const trimmed = auditNotes.trim();
                  if (target.decision === 'reject' && trimmed.length < 5) {
                    setAuditModalError(
                      'Please enter a clear rejection explanation (at least 5 characters).'
                    );
                    return;
                  }
                  setAuditActionProp(null);
                  await handleAdminDecision(
                    target.prop.id,
                    target.decision,
                    undefined,
                    trimmed,
                    target.decision === 'approve' ? auditPublishOnApprove : undefined
                  );
                }}
                className={`px-4 py-1.5 text-white rounded-lg font-semibold ${
                  auditActionProp.decision === 'reject'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : auditActionProp.decision === 'unpublish'
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-[#144234] hover:bg-[#1B5441]'
                }`}
              >
                {auditActionProp.decision === 'reject'
                  ? 'Confirm Rejection'
                  : auditActionProp.decision === 'approve'
                    ? 'Confirm Approval'
                    : auditActionProp.decision === 'publish'
                      ? 'Confirm Publish'
                      : auditActionProp.decision === 'unpublish'
                        ? 'Confirm Unpublish'
                        : 'Submit Audit Decision'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Verification Audit Logs Modal (Read-only Immutable Trail) */}
      {auditModalProp && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-2xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-xl border border-slate-200 space-y-4 text-xs max-h-[85vh] flex flex-col">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <History className="w-4 h-4 text-[#144234]" />
                  <h3 className="text-base font-bold text-slate-900">Verification Audit Trail</h3>
                  {auditModalProp.isSample && (
                    <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-semibold uppercase">
                      Sample / Demo Listing
                    </span>
                  )}
                </div>
                <p className="text-slate-600 font-medium">
                  {auditModalProp.name} <span className="font-mono text-slate-400">({auditModalProp.id})</span>
                </p>
                <p className="text-[11px] text-slate-400">
                  Read-only chronological moderation &amp; publication history (newest events first). Audit records cannot be edited or deleted.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close verification audit trail"
                onClick={() => {
                  setAuditModalProp(null);
                  setAuditLogsError(null);
                }}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto space-y-3 flex-1 pr-1">
              {isLoadingLogs ? (
                <div className="p-8 text-center text-slate-500 flex flex-col items-center gap-2">
                  <RefreshCw className="w-5 h-5 animate-spin text-[#144234]" />
                  <span>Loading verification audit trail...</span>
                </div>
              ) : auditLogsError ? (
                <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 space-y-2">
                  <div className="flex items-center gap-2 font-bold">
                    <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
                    <span>Failed to load audit history</span>
                  </div>
                  <p className="text-[11px] text-rose-800">{auditLogsError}</p>
                  <button
                    type="button"
                    onClick={() => handleOpenAuditLogs(auditModalProp)}
                    className="px-3 py-1.5 rounded-lg bg-white border border-rose-300 hover:bg-rose-100 text-rose-900 font-semibold inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Retry</span>
                  </button>
                </div>
              ) : auditLogs.length === 0 ? (
                <div className="p-8 text-center bg-slate-50 rounded-xl border border-slate-200 space-y-1.5">
                  <History className="w-6 h-6 text-slate-400 mx-auto" />
                  <div className="font-semibold text-slate-700">
                    No audit history recorded yet
                  </div>
                  <p className="text-[11px] text-slate-500 max-w-sm mx-auto">
                    Listing submissions, approvals, rejections, change requests, and publish or unpublish events will appear here once recorded.
                  </p>
                </div>
              ) : (
                sortAuditLogsNewestFirst(auditLogs).map((log) => {
                  const eventType = (log.eventType ||
                    classifyAuditLogEvent(log)) as AuditEventType;
                  const pubTransition = getPublicationTransitionDisplay(log);
                  const eventBadgeClass =
                    eventType === 'Approved' || eventType === 'Published'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : eventType === 'Rejected'
                        ? 'bg-rose-50 text-rose-800 border-rose-200'
                        : eventType === 'Unpublished' || eventType === 'Changes Requested'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : eventType === 'Returned to Pending'
                            ? 'bg-sky-50 text-sky-800 border-sky-200'
                            : 'bg-slate-100 text-slate-800 border-slate-300';

                  return (
                    <div
                      key={log.id}
                      className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 pb-2">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold border ${eventBadgeClass}`}
                        >
                          {eventType}
                        </span>
                        <span className="text-[11px] text-slate-500 font-mono">
                          {formatAuditTimestamp(log.createdAt)}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                        <div className="p-2 rounded-lg bg-white border border-slate-200/80">
                          <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                            Approval Status
                          </div>
                          <div className="font-semibold text-slate-800 mt-0.5">
                            {log.previousApproval ?? 'Initial'} → {log.newApproval}
                          </div>
                        </div>

                        <div className="p-2 rounded-lg bg-white border border-slate-200/80">
                          <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                            Verification Status
                          </div>
                          <div className="font-semibold text-slate-800 mt-0.5">
                            {log.previousStatus ?? 'Initial'} → {log.newStatus}
                          </div>
                        </div>

                        <div className="p-2 rounded-lg bg-white border border-slate-200/80">
                          <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                            Publication Status
                          </div>
                          {pubTransition.hasPublicationTransition ? (
                            <div className="font-semibold text-slate-800 mt-0.5">
                              {pubTransition.previousLabel} → {pubTransition.newLabel}
                            </div>
                          ) : (
                            <div className="text-amber-800 font-medium mt-0.5">
                              {pubTransition.summaryText}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 bg-white px-2.5 py-1.5 rounded-lg border border-slate-200/80">
                        <div>
                          <span className="text-slate-400">Actor: </span>
                          <span className="font-semibold text-slate-800">
                            {log.actorName ||
                              (log.actorUserId ? 'Removed / Unknown Account' : 'System')}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">Role: </span>
                          <span className="font-medium text-slate-700">
                            {formatAuditActorRole(log.actorRole)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">User ID: </span>
                          <span className="font-mono text-slate-700">
                            {log.actorUserId || 'Not recorded'}
                          </span>
                        </div>
                        {isAdmin && log.actorEmail && (
                          <div>
                            <span className="text-slate-400">Email: </span>
                            <span className="font-mono text-slate-700">{log.actorEmail}</span>
                          </div>
                        )}
                      </div>

                      <div className="text-[11px] text-slate-700">
                        <span className="font-semibold text-slate-800">
                          {eventType === 'Rejected' ? 'Rejection Reason: ' : 'Moderation Notes: '}
                        </span>
                        <span>{log.notes?.trim() || 'No notes recorded.'}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Restore Sample Confirmation Modal */}
      {confirmResetOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-2xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-3 text-[#144234]">
              <RotateCcw className="w-5 h-5" />
              <h3 className="text-base font-bold text-slate-900">Restore Sample Entries?</h3>
            </div>
            <p className="text-xs text-slate-600">
              Any missing Bengaluru sample properties from the initial 13-entry dataset will be restored without overwriting custom or modified listings.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded-lg font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleResetData}
                className="px-4 py-1.5 text-xs text-white bg-[#144234] hover:bg-[#1B5441] rounded-lg font-semibold shadow-xs"
              >
                Restore Missing Samples
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDeleteId && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-2xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-3 text-rose-600">
              <AlertTriangle className="w-6 h-6" />
              <h3 className="text-base font-bold text-slate-900">Delete Property Listing?</h3>
            </div>
            <p className="text-xs text-slate-600">
              Are you sure you want to permanently delete this property? All associated analytics, map pins, and comparison references will update immediately.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded-lg font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleDelete(confirmDeleteId)}
                className="px-4 py-1.5 text-xs text-white bg-rose-600 hover:bg-rose-700 rounded-lg font-semibold shadow-xs"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-2xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl border border-slate-200 my-8 max-h-[90vh] overflow-y-auto space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">
                {editingProperty ? `Edit Listing (${editingProperty.id})` : 'Add New Property to Dataset'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                aria-label="Close listing editor modal"
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="space-y-4 text-xs">
              {/* Name */}
              <div className="space-y-1">
                <label className="font-semibold text-slate-700">Property Name *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Greenwood Scholars Residency"
                  className="w-full p-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-1 focus:ring-[#144234]"
                />
              </div>

              {/* Category & Locality */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700">Category *</label>
                  <select
                    value={category}
                    onChange={(e) => {
                      const newCat = e.target.value as PropertyCategory;
                      setCategory(newCat);
                      if (newCat === 'Student PG') {
                        setImageUrl('/images/bengaluru_student_pg_1794064061182.jpg');
                      } else if (newCat === 'Residential') {
                        setImageUrl('/images/bengaluru_residential_apt_1794064061625.jpg');
                      } else {
                        setImageUrl('/images/bengaluru_commercial_office_1794064061447.jpg');
                      }
                    }}
                    className="w-full p-2 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="Student PG">Student PG</option>
                    <option value="Residential">Residential</option>
                    <option value="Commercial">Commercial</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-slate-700">Locality *</label>
                  <select
                    value={locality}
                    onChange={(e) => setLocality(e.target.value)}
                    className="w-full p-2 rounded-lg border border-slate-300 bg-white"
                  >
                    {BENGALURU_LOCALITIES.filter(l => l !== 'All Localities').map(l => (
                      <option key={l} value={l}>{l}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Transaction Intent & Marketplace Segment */}
              <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700">Transaction Intent</label>
                  <select
                    value={transactionType}
                    onChange={(e) => setTransactionType(e.target.value as TransactionType)}
                    className="w-full p-2 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="Rent">Rent / Lease</option>
                    <option value="Buy">Buy / For Sale</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-slate-700">Marketplace Segment</label>
                  <select
                    value={marketplaceCategory}
                    onChange={(e) =>
                      setMarketplaceCategory(e.target.value as MarketplaceCategory)
                    }
                    className="w-full p-2 rounded-lg border border-slate-300 bg-white"
                  >
                    {MARKETPLACE_CATEGORIES.map((seg) => (
                      <option key={seg} value={seg}>
                        {seg}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Exact Address */}
              <div className="space-y-1">
                <label className="font-semibold text-slate-700">Full Address / Location *</label>
                <input
                  type="text"
                  required
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g. 7th Main, 4th Block, Koramangala, Bengaluru"
                  className="w-full p-2 rounded-lg border border-slate-300"
                />
              </div>

              {/* Rent / Buy Sale Price / Deposit */}
              <div className="grid grid-cols-2 gap-3">
                {transactionType === 'Buy' && (
                  <div className="space-y-1 col-span-2">
                    <label className="font-semibold text-slate-700">
                      Asking Sale Price (₹) *
                    </label>
                    <input
                      type="number"
                      required
                      min={100000}
                      step={50000}
                      value={salePriceInr || ''}
                      onChange={(e) => setSalePriceInr(Number(e.target.value))}
                      placeholder="e.g. 14500000 for ₹1.45 Cr"
                      className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                    />
                  </div>
                )}

                <div className="space-y-1">
                  <label className="font-semibold text-slate-700">
                    {transactionType === 'Buy'
                      ? 'Est. Monthly Yield Benchmark (₹)'
                      : 'Monthly Rent (₹) *'}
                  </label>
                  <input
                    type="number"
                    required={transactionType !== 'Buy'}
                    min={transactionType === 'Buy' ? 0 : 1000}
                    value={rent}
                    onChange={(e) => setRent(Number(e.target.value))}
                    className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                  />
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-slate-700">
                    {transactionType === 'Buy' ? 'Booking / Token Amount (₹)' : 'Security Deposit (₹)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={deposit}
                    onChange={(e) => setDeposit(Number(e.target.value))}
                    className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                  />
                </div>
              </div>

              {(marketplaceCategory === 'Plots & Land' ||
                marketplaceCategory === 'Independent Houses & Villas') && (
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700">
                    Plot / Site Dimensions (optional)
                  </label>
                  <input
                    type="text"
                    value={plotDimensions}
                    onChange={(e) => setPlotDimensions(e.target.value)}
                    placeholder="e.g. 40 x 60 ft · East Facing Corner"
                    className="w-full p-2 rounded-lg border border-slate-300"
                  />
                </div>
              )}

              {/* Nearest Hub & Distance */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700">Transit / Academic Hub Name *</label>
                  <input
                    type="text"
                    required
                    value={nearestHub}
                    onChange={(e) => setNearestHub(e.target.value)}
                    placeholder="e.g. Christ University / Sony World"
                    className="w-full p-2 rounded-lg border border-slate-300"
                  />
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-slate-700">Distance to Hub (km) *</label>
                  <input
                    type="number"
                    step={0.1}
                    min={0.1}
                    value={distance}
                    onChange={(e) => setDistance(Number(e.target.value))}
                    className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                  />
                </div>
              </div>

              {/* Transit & Metro */}
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={metroConnectivity}
                    onChange={(e) => setMetroConnectivity(e.target.checked)}
                    className="rounded accent-[#144234]"
                  />
                  <span>Has Namma Metro Station Nearby</span>
                </label>

                {metroConnectivity && (
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <div className="space-y-1">
                      <label className="text-[11px] text-slate-600">Metro Station Name</label>
                      <input
                        type="text"
                        value={nearestMetroStation}
                        onChange={(e) => setNearestMetroStation(e.target.value)}
                        placeholder="e.g. Indiranagar Purple Line"
                        className="w-full p-1.5 rounded border border-slate-300 bg-white"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-slate-600">Distance to Metro (km)</label>
                      <input
                        type="number"
                        step={0.1}
                        value={distanceToMetroKm}
                        onChange={(e) => setDistanceToMetroKm(Number(e.target.value))}
                        className="w-full p-1.5 rounded border border-slate-300 bg-white font-mono"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Data Source Provenance */}
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                  Data Source & Provenance
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-700">Data Source Type</label>
                    {editingProperty?.isSample ? (
                      <div className="w-full p-2 rounded border border-amber-200 bg-amber-50 text-amber-900 text-[11px] font-semibold">
                        {SOURCE_CATEGORY_LABELS.sample_dataset} (locked)
                      </div>
                    ) : (
                      <select
                        value={sourceCategory}
                        onChange={(e) => {
                          const nextCat = e.target.value as PropertySourceCategory;
                          setSourceCategory(nextCat);
                          if (nextCat === 'sample_dataset' && verificationStatus === 'Verified') {
                            setVerificationStatus('Academic Dataset');
                          } else if (
                            nextCat !== 'sample_dataset' &&
                            (verificationStatus === 'Demo Verified' ||
                              verificationStatus === 'Academic Dataset')
                          ) {
                            setVerificationStatus('Pending Audit');
                          }
                        }}
                        className="w-full p-1.5 rounded border border-slate-300 bg-white text-xs"
                      >
                        <option value="owner_submitted">{SOURCE_CATEGORY_LABELS.owner_submitted}</option>
                        <option value="agent_submitted">{SOURCE_CATEGORY_LABELS.agent_submitted}</option>
                        {isAdmin && (
                          <option value="verified_source">{SOURCE_CATEGORY_LABELS.verified_source}</option>
                        )}
                        {isAdmin && !editingProperty && (
                          <option value="sample_dataset">{SOURCE_CATEGORY_LABELS.sample_dataset}</option>
                        )}
                      </select>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-700">Source / Provider Name</label>
                    <input
                      type="text"
                      value={sourceName}
                      onChange={(e) => setSourceName(e.target.value)}
                      placeholder="e.g. Owner, Agency, or Registry name"
                      className="w-full p-1.5 rounded border border-slate-300 bg-white text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-600">RERA / Reference ID (optional)</label>
                    <input
                      type="text"
                      value={referenceOrReraId}
                      onChange={(e) => setReferenceOrReraId(e.target.value)}
                      placeholder="e.g. PRM/KA/RERA/..."
                      className="w-full p-1.5 rounded border border-slate-300 bg-white font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-600">Source Reference URL (optional)</label>
                    <input
                      type="url"
                      value={sourceUrl}
                      onChange={(e) => setSourceUrl(e.target.value)}
                      placeholder="https://..."
                      className="w-full p-1.5 rounded border border-slate-300 bg-white font-mono text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Community Score & Verification Status */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700">Community Livability Score (0-100)</label>
                  <input
                    type="number"
                    min={50}
                    max={100}
                    value={communityScore}
                    onChange={(e) => setCommunityScore(Number(e.target.value))}
                    className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                  />
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-slate-700">Verification Status</label>
                  {isAdmin ? (
                    <select
                      value={verificationStatus}
                      onChange={(e) => setVerificationStatus(e.target.value as VerificationStatus)}
                      className="w-full p-2 rounded-lg border border-slate-300 bg-white"
                    >
                      {editingProperty?.isSample || sourceCategory === 'sample_dataset' ? (
                        <>
                          <option value="Demo Verified">Demo Verified</option>
                          <option value="Academic Dataset">Academic Dataset</option>
                          <option value="Pending Audit">Pending Audit</option>
                          <option value="Rejected">Rejected</option>
                        </>
                      ) : (
                        <>
                          <option value="Verified">Verified</option>
                          <option value="Pending Audit">Pending Audit</option>
                          <option value="Rejected">Rejected</option>
                        </>
                      )}
                    </select>
                  ) : (
                    <div className="w-full p-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-600 text-[11px]">
                      {editingProperty?.verificationStatus || 'Pending Audit'} (Admin approval required)
                    </div>
                  )}
                </div>
              </div>

              {/* Amenities Selector */}
              <div className="space-y-2">
                <label className="font-semibold text-slate-700 block">Amenities Checklist</label>
                <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto p-2 bg-slate-50 rounded-lg border border-slate-200">
                  {ALL_AVAILABLE_AMENITIES.map((a, idx) => (
                    <label key={idx} className="flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={amenities.includes(a)}
                        onChange={() => handleToggleAmenity(a)}
                        className="rounded accent-[#144234]"
                      />
                      <span className="truncate">{a}</span>
                    </label>
                  ))}
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-slate-600 block">
                    Additional Amenities (comma-separated, aliases normalized automatically)
                  </label>
                  <input
                    type="text"
                    value={customAmenitiesText}
                    onChange={(e) => setCustomAmenitiesText(e.target.value)}
                    placeholder="e.g. Server Room Infrastructure, LEED Gold Certified"
                    className="w-full p-2 rounded-lg border border-slate-300 text-xs"
                  />
                </div>
              </div>

              {/* Image URL & Preview */}
              <div className="space-y-1.5">
                <label className="font-semibold text-slate-700 block">Property Image URL</label>
                <div className="flex gap-3 items-center">
                  <div className="w-16 h-12 rounded-lg overflow-hidden bg-slate-100 border border-slate-200 shrink-0">
                    <img
                      src={resolvePropertyImageUrl(imageUrl, category)}
                      alt="Preview"
                      onError={(e) => {
                        const target = e.currentTarget;
                        const catFallback = CATEGORY_FALLBACK_IMAGES[category] || DEFAULT_FALLBACK_IMAGE;
                        if (target.src.includes(catFallback) || target.src.endsWith(DEFAULT_FALLBACK_IMAGE)) {
                          target.src = DEFAULT_FALLBACK_IMAGE;
                        } else {
                          target.src = catFallback;
                        }
                      }}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <input
                    type="text"
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder="e.g. /images/bengaluru_student_pg_1794064061182.jpg or https://..."
                    className="flex-1 p-2 rounded-lg border border-slate-300 text-xs font-mono"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-600 block">
                      Additional Gallery Image URLs (comma-separated, optional)
                    </label>
                    <input
                      type="text"
                      value={galleryImagesText}
                      onChange={(e) => setGalleryImagesText(e.target.value)}
                      placeholder="/images/tours/tour_apartment_living.jpg, https://..."
                      className="w-full p-2 rounded-lg border border-slate-300 text-xs font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-600 block">
                      360° Panorama Image URL (optional, Owner-Submitted Media)
                    </label>
                    <input
                      type="text"
                      value={panoramaImageUrl}
                      onChange={(e) => setPanoramaImageUrl(e.target.value)}
                      placeholder="/images/tours/tour_apartment_living.jpg or https://..."
                      className="w-full p-2 rounded-lg border border-slate-300 text-xs font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* Description */}
              <div className="space-y-1">
                <label className="font-semibold text-slate-700">Overview / Notes</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full p-2 rounded-lg border border-slate-300"
                />
              </div>

              {/* Submit Buttons */}
              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 bg-[#144234] hover:bg-[#1B5441] disabled:opacity-60 text-white font-semibold rounded-lg shadow-xs flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>
                    {isSubmitting
                      ? 'Saving...'
                      : editingProperty
                        ? 'Update Property'
                        : 'Save New Listing'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};
