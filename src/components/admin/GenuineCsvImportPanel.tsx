import React, { useState, useEffect, useCallback } from 'react';
import type { Property } from '../../types/property';
import {
  downloadGenuineCsvTemplateViaApi,
  fetchManageableGenuinePropertiesFromApi,
  previewGenuineCsvViaApi,
  importGenuineCsvViaApi,
  updateGenuinePropertyViaApi,
  verifyGenuinePropertyViaApi,
  updateGenuineAvailabilityViaApi,
  fetchGenuineVerificationLogsFromApi,
  deleteGenuinePropertyViaApi,
  syncGenuinePropertiesToSupabaseViaApi,
  type GenuineCsvPreviewResult,
  type GenuineCsvImportResult,
  type GenuineStorageStatusInfo,
  type VerificationLogItem,
} from '../../utils/storage';
import {
  getGenuineConfigurationLabel,
  getPropertySourceInfo,
  sanitizeProvenanceUrl,
} from '../../utils/propertySource';
import { useAuth } from '../../context/AuthContext';
import {
  Download,
  Upload,
  FileSpreadsheet,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Clock,
  ShieldCheck,
  ExternalLink,
  History,
  Trash2,
  RefreshCw,
  Database,
  X,
  CalendarCheck,
  Phone,
  Pencil,
} from 'lucide-react';

interface GenuineCsvImportPanelProps {
  onPublicPropertiesRefresh?: () => Promise<void> | void;
  onSelectProperty: (prop: Property) => void;
  onStatusToast: (msg: string) => void;
  onErrorToast: (msg: string) => void;
}

export const GenuineCsvImportPanel: React.FC<GenuineCsvImportPanelProps> = ({
  onPublicPropertiesRefresh,
  onSelectProperty,
  onStatusToast,
  onErrorToast,
}) => {
  const { authFetch } = useAuth();
  const [genuineProps, setGenuineProps] = useState<Property[]>([]);
  const [storageStatus, setStorageStatus] = useState<GenuineStorageStatusInfo | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [csvText, setCsvText] = useState('');
  const [csvFileName, setCsvFileName] = useState('');
  const [previewResult, setPreviewResult] = useState<GenuineCsvPreviewResult | null>(null);
  const [lastImportResult, setLastImportResult] = useState<GenuineCsvImportResult | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  const [statusFilter, setStatusFilter] = useState<
    'all' | 'pending' | 'changes_requested' | 'verified' | 'rejected'
  >('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'Student PG' | 'Residential'>('all');

  // Edit listing modal state
  const [editTarget, setEditTarget] = useState<Property | null>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    category: 'Student PG' as 'Student PG' | 'Residential',
    locality: '',
    address: '',
    rent: '',
    deposit: '',
    bhkOrRoomSharing: '',
    furnishing: 'Semi-Furnished' as 'Fully Furnished' | 'Semi-Furnished' | 'Unfurnished',
    amenitiesText: '',
    contactConsent: false,
    contactInfo: '',
    sourceName: '',
    sourceUrl: '',
    availabilityConfirmationDate: '',
    latitude: '',
    longitude: '',
    nearestHub: '',
    areaSqFt: '',
    description: '',
    notes: '',
  });
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Verify details modal state
  const [verifyTarget, setVerifyTarget] = useState<{
    prop: Property;
    decision: 'approve' | 'reject' | 'changes_requested' | 'pending';
  } | null>(null);
  const [verifyNotes, setVerifyNotes] = useState('');

  // Availability confirmation modal state
  const [availabilityTarget, setAvailabilityTarget] = useState<Property | null>(null);
  const [availConfirmed, setAvailConfirmed] = useState<boolean>(true);
  const [availDate, setAvailDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [availNotes, setAvailNotes] = useState<string>('');

  // Audit logs modal state
  const [logsProp, setLogsProp] = useState<Property | null>(null);
  const [logsList, setLogsList] = useState<VerificationLogItem[]>([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<Property | null>(null);

  const loadGenuineProperties = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetchManageableGenuinePropertiesFromApi(authFetch);
      setGenuineProps(res.properties);
      setStorageStatus(res.storageStatus);
    } catch (err: any) {
      onErrorToast(err?.message || 'Unable to load genuine imported listings.');
    } finally {
      setIsLoading(false);
    }
  }, [authFetch, onErrorToast]);

  useEffect(() => {
    loadGenuineProperties();
  }, [loadGenuineProperties]);

  const handleDownloadTemplate = async () => {
    try {
      await downloadGenuineCsvTemplateViaApi(authFetch);
      onStatusToast('Downloaded CSV template (genuine_bengaluru_properties_template.csv).');
    } catch (err: any) {
      onErrorToast(err?.message || 'Failed to download CSV template.');
    }
  };

  const runPreviewValidation = async (textToValidate: string) => {
    if (!textToValidate.trim()) {
      onErrorToast('Please select a CSV file or paste CSV content before validating.');
      return;
    }
    setIsPreviewing(true);
    setLastImportResult(null);
    try {
      const preview = await previewGenuineCsvViaApi(authFetch, textToValidate);
      setPreviewResult(preview);
      onStatusToast(
        `Validated ${preview.totalRows} CSV rows: ${preview.validCount} valid, ${preview.duplicateCount} duplicates, ${preview.invalidCount} invalid.`
      );
    } catch (err: any) {
      onErrorToast(err?.message || 'Failed to validate CSV data.');
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvFileName(file.name);
    const text = await file.text();
    setCsvText(text);
    await runPreviewValidation(text);
    e.target.value = '';
  };

  const handleImportValidRows = async () => {
    if (!csvText.trim() || isImporting) return;
    setIsImporting(true);
    try {
      const result = await importGenuineCsvViaApi(authFetch, csvText);
      setLastImportResult(result);
      setPreviewResult(result.preview);
      await loadGenuineProperties();
      const inserted = result.insertedCount ?? result.importedCount;
      onStatusToast(
        `Batch ${result.batchId}: ${inserted} inserted as Pending Audit (unconfirmed availability), ${result.duplicateCount} duplicate, ${result.invalidCount} invalid${result.failedCount > 0 ? `, ${result.failedCount} failed` : ''}.`
      );
    } catch (err: any) {
      onErrorToast(err?.message || 'CSV import failed.');
    } finally {
      setIsImporting(false);
    }
  };

  const handleSyncToSupabase = async () => {
    setIsSyncing(true);
    try {
      const res = await syncGenuinePropertiesToSupabaseViaApi(authFetch);
      setStorageStatus(res.storageStatus);
      if (res.syncResult.synced) {
        onStatusToast(`Synced ${res.syncResult.upsertedCount} genuine property records to Supabase.`);
        await loadGenuineProperties();
      } else {
        onErrorToast(res.syncResult.reason || 'Supabase genuine_properties schema is not ready yet.');
      }
    } catch (err: any) {
      onErrorToast(err?.message || 'Sync to Supabase failed.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSubmitVerification = async () => {
    if (!verifyTarget) return;
    const { prop, decision } = verifyTarget;
    setVerifyTarget(null);
    try {
      const updated = await verifyGenuinePropertyViaApi(
        authFetch,
        prop.id,
        decision,
        verifyNotes.trim() || `Genuine listing details reviewed (${decision})`
      );
      setGenuineProps((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      await loadGenuineProperties();
      await onPublicPropertiesRefresh?.();
      onStatusToast(
        decision === 'approve'
          ? `Verified details & source for "${updated.name}". Live availability remains tracked separately.`
          : decision === 'reject'
            ? `Rejected "${updated.name}" from public display.`
            : `Updated moderation status for "${updated.name}".`
      );
    } catch (err: any) {
      onErrorToast(err?.message || 'Verification decision failed.');
    }
  };

  const handleSubmitAvailability = async () => {
    if (!availabilityTarget) return;
    const target = availabilityTarget;
    setAvailabilityTarget(null);
    try {
      const updated = await updateGenuineAvailabilityViaApi(authFetch, target.id, {
        isCurrentlyAvailable: availConfirmed,
        availabilityConfirmationDate: availDate,
        notes: availNotes.trim(),
      });
      setGenuineProps((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      await loadGenuineProperties();
      await onPublicPropertiesRefresh?.();
      onStatusToast(
        availConfirmed
          ? `Confirmed live availability for "${updated.name}" as of ${availDate}.`
          : `Marked "${updated.name}" availability as unconfirmed.`
      );
    } catch (err: any) {
      onErrorToast(err?.message || 'Failed updating availability confirmation.');
    }
  };

  const handleOpenLogs = async (prop: Property) => {
    setLogsProp(prop);
    setLogsList([]);
    setIsLoadingLogs(true);
    try {
      const logs = await fetchGenuineVerificationLogsFromApi(authFetch, prop.id);
      setLogsList(logs);
    } catch (err: any) {
      onErrorToast(err?.message || 'Failed loading audit logs.');
    } finally {
      setIsLoadingLogs(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    try {
      await deleteGenuinePropertyViaApi(authFetch, target.id);
      setGenuineProps((prev) => prev.filter((item) => item.id !== target.id));
      await loadGenuineProperties();
      await onPublicPropertiesRefresh?.();
      onStatusToast(`Removed genuine listing "${target.name}" (${target.id}).`);
    } catch (err: any) {
      onErrorToast(err?.message || 'Failed deleting genuine listing.');
    }
  };

  const openEditModal = (prop: Property) => {
    const src = getPropertySourceInfo(prop);
    const cat: 'Student PG' | 'Residential' =
      prop.category === 'Student PG' ? 'Student PG' : 'Residential';
    setEditTarget(prop);
    setEditForm({
      name: prop.name,
      category: cat,
      locality: prop.locality,
      address: prop.location,
      rent: String(prop.rent),
      deposit: String(prop.deposit),
      bhkOrRoomSharing:
        cat === 'Student PG'
          ? prop.specs.pgRoomSharing || 'Double Sharing'
          : prop.specs.residentialBhk || '2 BHK',
      furnishing:
        prop.specs.furnishing === 'Fully Furnished' ||
        prop.specs.furnishing === 'Unfurnished'
          ? prop.specs.furnishing
          : 'Semi-Furnished',
      amenitiesText: prop.amenities.join('; '),
      contactConsent: Boolean(prop.sourceDetails?.contactConsent),
      contactInfo: src.consentedContact || '',
      sourceName: src.sourceName,
      sourceUrl: src.sourceUrl || '',
      availabilityConfirmationDate: src.availabilityInfo.confirmationDate || '',
      latitude:
        Array.isArray(prop.coordinates) && Number.isFinite(prop.coordinates[0])
          ? String(prop.coordinates[0])
          : '',
      longitude:
        Array.isArray(prop.coordinates) && Number.isFinite(prop.coordinates[1])
          ? String(prop.coordinates[1])
          : '',
      nearestHub: prop.nearestHub || '',
      areaSqFt: prop.specs.areaSqFt > 0 ? String(prop.specs.areaSqFt) : '',
      description: prop.description || '',
      notes: '',
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget || isSavingEdit) return;
    setIsSavingEdit(true);
    try {
      const parsedRent = Number(editForm.rent);
      const parsedDeposit = Number(editForm.deposit);
      const parsedArea = editForm.areaSqFt.trim() ? Number(editForm.areaSqFt) : 0;
      const hasLat = editForm.latitude.trim() !== '';
      const hasLng = editForm.longitude.trim() !== '';
      const amenities = editForm.amenitiesText
        .split(/[;|,]/)
        .map((s) => s.trim())
        .filter(Boolean);

      const updated = await updateGenuinePropertyViaApi(authFetch, editTarget.id, {
        name: editForm.name.trim(),
        category: editForm.category,
        locality: editForm.locality.trim(),
        address: editForm.address.trim(),
        rent: parsedRent,
        deposit: parsedDeposit,
        bhkOrRoomSharing: editForm.bhkOrRoomSharing.trim(),
        furnishing: editForm.furnishing,
        amenities,
        contactConsent: editForm.contactConsent,
        contactInfo: editForm.contactConsent ? editForm.contactInfo.trim() : '',
        sourceName: editForm.sourceName.trim(),
        sourceUrl: editForm.sourceUrl.trim(),
        availabilityConfirmationDate: editForm.availabilityConfirmationDate.trim(),
        ...(hasLat || hasLng
          ? {
              latitude: hasLat ? Number(editForm.latitude) : null,
              longitude: hasLng ? Number(editForm.longitude) : null,
            }
          : {}),
        nearestHub: editForm.nearestHub.trim(),
        areaSqFt: parsedArea,
        description: editForm.description.trim(),
        notes: editForm.notes.trim() || undefined,
      });
      setEditTarget(null);
      setGenuineProps((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      await loadGenuineProperties();
      await onPublicPropertiesRefresh?.();
      onStatusToast(
        `Saved edits to "${updated.name}". Listing returned to Pending Audit for explicit Admin re-approval before public display.`
      );
    } catch (err: any) {
      onErrorToast(err?.message || 'Failed to save listing edits.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const filteredProps = genuineProps.filter((prop) => {
    const src = getPropertySourceInfo(prop);
    if (statusFilter === 'changes_requested') {
      if (prop.approvalStatus !== 'changes_requested') return false;
    } else if (statusFilter === 'pending') {
      if (src.verificationTone !== 'pending' || prop.approvalStatus === 'changes_requested') {
        return false;
      }
    } else if (statusFilter !== 'all' && src.verificationTone !== statusFilter) {
      return false;
    }
    if (categoryFilter !== 'all' && prop.category !== categoryFilter) return false;
    return true;
  });

  return (
    <div className="space-y-6 text-xs">
      {/* Storage Mode & Metrics Banner */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-[#144234]" />
              <span>Manual Genuine Property Collection & CSV Import (Bengaluru PGs & Flats)</span>
            </h2>
            <p className="text-slate-500 mt-0.5">
              Stored separately in <span className="font-mono text-slate-700">genuine_properties</span>. Never alters historical records, RentWise benchmarks, ML models, or sample data.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadGenuineProperties}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleSyncToSupabase}
              disabled={isSyncing}
              className="px-3 py-1.5 rounded-lg bg-[#144234] hover:bg-[#1B5441] disabled:opacity-60 text-white font-semibold flex items-center gap-1.5"
            >
              <Database className="w-3.5 h-3.5" />
              <span>{isSyncing ? 'Syncing...' : 'Sync to Supabase'}</span>
            </button>
          </div>
        </div>

        {storageStatus && (
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 col-span-2 sm:col-span-1">
              <div className="text-[10px] uppercase text-slate-400 font-semibold">Storage Mode</div>
              <div
                className={`font-bold mt-0.5 ${
                  storageStatus.tableReady ? 'text-emerald-700' : 'text-amber-800'
                }`}
              >
                {storageStatus.storageMode}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-[10px] uppercase text-slate-400 font-semibold">Total Genuine</div>
              <div className="font-mono font-bold text-slate-900 text-sm mt-0.5">
                {storageStatus.totalCount}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200">
              <div className="text-[10px] uppercase text-amber-800 font-semibold">Pending Audit</div>
              <div className="font-mono font-bold text-amber-900 text-sm mt-0.5">
                {storageStatus.pendingCount}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
              <div className="text-[10px] uppercase text-emerald-800 font-semibold">Verified Details</div>
              <div className="font-mono font-bold text-emerald-900 text-sm mt-0.5">
                {storageStatus.verifiedCount}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-sky-50/70 border border-sky-200">
              <div className="text-[10px] uppercase text-sky-800 font-semibold">Confirmed Avail.</div>
              <div className="font-mono font-bold text-sky-900 text-sm mt-0.5">
                {storageStatus.confirmedAvailableCount}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-rose-50/70 border border-rose-200">
              <div className="text-[10px] uppercase text-rose-800 font-semibold">Rejected</div>
              <div className="font-mono font-bold text-rose-900 text-sm mt-0.5">
                {storageStatus.rejectedCount}
              </div>
            </div>
          </div>
        )}

        {storageStatus && storageStatus.storageMode === 'supabase-unavailable' && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-700" />
            <div>
              <span className="font-bold">Supabase Genuine Storage Unavailable (No Silent Local Fallback): </span>
              <span>
                {storageStatus.reason ||
                  'Unable to reach public.genuine_properties in Supabase PostgreSQL. Verify database connection or migration 003 status.'}
              </span>
            </div>
          </div>
        )}

        {storageStatus &&
          storageStatus.storageMode === 'local-fallback' &&
          !storageStatus.tableReady && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
              <div>
                <span className="font-bold">Local-Only Dev Mode (Supabase Env Not Configured): </span>
                <span>
                  Running without Supabase credentials. When Supabase is configured in production, persistence enforces PostgreSQL strictly without silent fallback.
                </span>
              </div>
            </div>
          )}
      </div>

      {/* Step 1 & Step 2: Template Download + CSV Upload & Validation */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          {/* Step 1: Download CSV Template */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#144234]">
              Step 1 · CSV Template & Rules
            </div>
            <p className="text-slate-600 leading-relaxed">
              Includes pre-formatted headers and example Bengaluru PG + Residential flat rows.
            </p>
            <ul className="text-[11px] text-slate-600 space-y-1 list-disc list-inside">
              <li>
                <strong>Student PG:</strong> use <em>Single / Double / Triple / 4 Sharing / Private Room</em> (BHK rejected).
              </li>
              <li>
                <strong>Residential:</strong> use <em>1 RK / 1 BHK / 2 BHK / 3 BHK / 4 BHK</em> (room sharing rejected).
              </li>
              <li>
                <strong>Map Coordinates:</strong> include <code className="font-mono">latitude, longitude</code> (Bengaluru bounds) or omit both to use locality center.
              </li>
              <li>
                <strong>Privacy:</strong> <code className="font-mono">contact</code> is saved ONLY when <code className="font-mono">contact_consent=yes</code>.
              </li>
            </ul>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="w-full py-2 px-3 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 font-semibold flex items-center justify-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-[#144234]" />
              <span>Download CSV Template</span>
            </button>
          </div>

          {/* Step 2: Upload & Preview CSV */}
          <div className="lg:col-span-2 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#144234]">
                Step 2 · Upload Completed CSV & Validate Every Row
              </div>
              {csvFileName && (
                <span className="font-mono text-[11px] text-slate-600 bg-white px-2 py-0.5 rounded border border-slate-200">
                  File: {csvFileName}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <label className="cursor-pointer px-3.5 py-2 rounded-lg bg-[#144234] hover:bg-[#1B5441] text-white font-semibold inline-flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5" />
                <span>Select CSV File</span>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                disabled={isPreviewing || !csvText.trim()}
                onClick={() => runPreviewValidation(csvText)}
                className="px-3.5 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-50 font-semibold text-slate-800"
              >
                {isPreviewing ? 'Validating...' : 'Validate & Preview Rows'}
              </button>

              {previewResult && previewResult.validCount > 0 && previewResult.missingHeaders.length === 0 && (
                <button
                  type="button"
                  disabled={isImporting}
                  onClick={handleImportValidRows}
                  className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-semibold flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    {isImporting
                      ? 'Importing...'
                      : `Import ${previewResult.validCount} Valid Row${previewResult.validCount === 1 ? '' : 's'} as Pending Audit`}
                  </span>
                </button>
              )}
            </div>

            <textarea
              rows={4}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder="Or paste CSV content here (header row + data rows), then click Validate & Preview Rows..."
              className="w-full p-2.5 rounded-lg border border-slate-300 bg-white font-mono text-[11px]"
            />

            <p className="text-[11px] text-slate-500">
              All newly imported listings default to <strong>Pending Audit</strong> (<code className="font-mono">is_published = false</code>, <code className="font-mono">is_currently_available = false</code>) until reviewed by an Admin.
            </p>
          </div>
        </div>

        {/* Last Import Summary */}
        {lastImportResult && (
          <div
            className={`p-3.5 rounded-xl border space-y-2 ${
              lastImportResult.failedCount > 0
                ? 'bg-amber-50 border-amber-200 text-amber-950'
                : 'bg-emerald-50 border-emerald-200 text-emerald-950'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-bold">Batch {lastImportResult.batchId} Completed: </span>
                <span>
                  <strong>{lastImportResult.insertedCount ?? lastImportResult.importedCount}</strong> inserted as{' '}
                  <strong>Pending Audit</strong> (Unconfirmed availability),{' '}
                  <strong>{lastImportResult.duplicateCount}</strong> duplicates skipped,{' '}
                  <strong>{lastImportResult.invalidCount}</strong> invalid skipped
                  {lastImportResult.failedCount > 0 ? (
                    <>
                      , <strong>{lastImportResult.failedCount}</strong> failed DB insert
                    </>
                  ) : null}
                  .
                </span>
              </div>
              <span className="font-mono text-[11px] bg-white px-2 py-0.5 rounded border border-black/10">
                Mode: {lastImportResult.storageMode}
              </span>
            </div>
            {lastImportResult.warnings && lastImportResult.warnings.length > 0 && (
              <div className="text-[11px] text-amber-900 bg-white/70 p-2 rounded border border-amber-200/80 space-y-0.5">
                {lastImportResult.warnings.map((w, idx) => (
                  <div key={idx}>{w}</div>
                ))}
              </div>
            )}
            {lastImportResult.failedRows && lastImportResult.failedRows.length > 0 && (
              <div className="text-[11px] text-rose-900 bg-white/80 p-2 rounded border border-rose-200 space-y-1">
                <div className="font-bold">Failed Rows ({lastImportResult.failedRows.length}):</div>
                {lastImportResult.failedRows.map((fr) => (
                  <div key={fr.rowNumber} className="font-mono">
                    Row #{fr.rowNumber} ({fr.propertyName}): {fr.reason}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Validation Preview Table */}
        {previewResult && (
          <div className="space-y-3 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-slate-800">
                Row-by-Row Pre-Import Validation Preview
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800">
                  Total: {previewResult.totalRows}
                </span>
                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900">
                  Valid: {previewResult.validCount}
                </span>
                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900">
                  Duplicates: {previewResult.duplicateCount}
                </span>
                <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-900">
                  Invalid: {previewResult.invalidCount}
                </span>
              </div>
            </div>

            {previewResult.missingHeaders.length > 0 && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-900">
                Missing required CSV headers:{' '}
                <span className="font-mono font-bold">
                  {previewResult.missingHeaders.join(', ')}
                </span>
              </div>
            )}

            {previewResult.rows.length > 0 && (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                      <th className="py-2 px-3">Row</th>
                      <th className="py-2 px-3">Status</th>
                      <th className="py-2 px-3">Property</th>
                      <th className="py-2 px-3">Category · Config</th>
                      <th className="py-2 px-3">Locality · Rent</th>
                      <th className="py-2 px-3">Source · Avail Date</th>
                      <th className="py-2 px-3">Validation / Duplicate Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {previewResult.rows.map((row) => (
                      <tr key={row.rowNumber} className="hover:bg-slate-50/70">
                        <td className="py-2 px-3 font-mono text-slate-500">#{row.rowNumber}</td>
                        <td className="py-2 px-3">
                          {row.status === 'valid' ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
                              <CheckCircle2 className="w-3 h-3" /> Valid
                            </span>
                          ) : row.status === 'duplicate' ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                              <AlertTriangle className="w-3 h-3" /> Duplicate
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200 font-semibold">
                              <XCircle className="w-3 h-3" /> Invalid
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 font-semibold text-slate-900">
                          {row.rawPreview.propertyName || '—'}
                        </td>
                        <td className="py-2 px-3 text-slate-700">
                          {row.rawPreview.category || '—'} · {row.rawPreview.bhkOrRoomSharing || '—'}
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-700">
                          {row.rawPreview.locality || '—'} · ₹{row.rawPreview.rent || '—'}
                        </td>
                        <td className="py-2 px-3 text-slate-600">
                          {row.rawPreview.source || '—'} ({row.rawPreview.availabilityConfirmationDate || '—'})
                          {row.rawPreview.latitude && row.rawPreview.longitude && (
                            <div className="text-[10px] font-mono text-slate-400">
                              {row.rawPreview.latitude}, {row.rawPreview.longitude}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-3 text-slate-600">
                          {row.duplicateInfo ? (
                            <span className="text-amber-800 font-medium">{row.duplicateInfo.reason}</span>
                          ) : row.errors.length > 0 ? (
                            <span className="text-rose-700">{row.errors.join(' ')}</span>
                          ) : (
                            <div className="space-y-0.5">
                              <span className="text-emerald-700">Ready to import as Pending Audit</span>
                              {row.warnings && row.warnings.length > 0 && (
                                <div className="text-[10px] text-amber-800">
                                  {row.warnings.join(' ')}
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Imported Genuine Properties Moderation Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="font-bold text-slate-800 uppercase tracking-wider">
              Imported Genuine Property Queue ({filteredProps.length} of {genuineProps.length})
            </span>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Admin verification confirms listing details & source only — confirm live availability separately using the Availability Check action.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="p-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium"
            >
              <option value="all">All Moderation Statuses</option>
              <option value="pending">Pending Audit</option>
              <option value="changes_requested">Changes Requested</option>
              <option value="verified">Verified Details</option>
              <option value="rejected">Rejected</option>
            </select>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as any)}
              className="p-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium"
            >
              <option value="all">All Categories (PG + Residential)</option>
              <option value="Student PG">Student PG Only</option>
              <option value="Residential">Residential Only</option>
            </select>
          </div>
        </div>

        {isLoading ? (
          <div className="p-8 text-center text-slate-500">Loading genuine imported properties...</div>
        ) : filteredProps.length === 0 ? (
          <div className="p-8 text-center text-slate-500">
            No manually collected genuine properties match the active filter yet. Download the CSV template above to add PGs or residential flats.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-semibold uppercase text-[11px]">
                  <th className="py-3 px-4">Listing & Address</th>
                  <th className="py-3 px-4">Category & Config</th>
                  <th className="py-3 px-4">Rent / Deposit</th>
                  <th className="py-3 px-4">Source & Consented Contact</th>
                  <th className="py-3 px-4">Availability Status</th>
                  <th className="py-3 px-4">Details Verification</th>
                  <th className="py-3 px-4 text-right">Moderation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProps.map((prop) => {
                  const src = getPropertySourceInfo(prop);
                  const configLabel = getGenuineConfigurationLabel(prop);
                  const safeUrl = sanitizeProvenanceUrl(src.sourceUrl);
                  return (
                    <tr key={prop.id} className="hover:bg-slate-50/60">
                      <td className="py-3 px-4 max-w-[230px]">
                        <button
                          type="button"
                          onClick={() => onSelectProperty(prop)}
                          className="font-bold text-slate-900 hover:text-[#144234] text-left block truncate max-w-full"
                        >
                          {prop.name}
                        </button>
                        <div className="text-[10px] text-slate-400 font-mono">{prop.id}</div>
                        <div className="text-[11px] text-slate-500 truncate" title={prop.location}>
                          {prop.locality} · {prop.location}
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-800">{prop.category}</div>
                        <div className="text-[11px] text-[#144234] font-medium">
                          {prop.category === 'Student PG' ? 'Sharing: ' : 'Unit: '}
                          {configLabel}
                        </div>
                        <div className="text-[10px] text-slate-400">{prop.specs.furnishing}</div>
                      </td>

                      <td className="py-3 px-4 font-mono">
                        <div className="font-bold text-[#144234]">
                          ₹{prop.rent.toLocaleString('en-IN')}/mo
                        </div>
                        <div className="text-[10px] text-slate-500">
                          Dep: ₹{prop.deposit.toLocaleString('en-IN')}
                        </div>
                      </td>

                      <td className="py-3 px-4 space-y-1 max-w-[210px]">
                        <div className="font-semibold text-slate-800 truncate">{src.sourceName}</div>
                        {safeUrl && (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-[#144234] underline"
                          >
                            <span>Source URL</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        <div className="text-[10px] flex items-center gap-1">
                          <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                          {src.consentedContact ? (
                            <span className="font-mono text-slate-700">{src.consentedContact}</span>
                          ) : (
                            <span className="text-amber-800">Withheld (No Consent)</span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-4 space-y-1">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border ${
                            src.availabilityInfo.statusTone === 'confirmed'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : src.availabilityInfo.statusTone === 'stale'
                                ? 'bg-rose-50 text-rose-800 border-rose-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          <Clock className="w-3 h-3" />
                          <span>{src.availabilityInfo.shortBadgeLabel}</span>
                        </span>
                        {src.availabilityInfo.confirmationDate && (
                          <div className="text-[10px] text-slate-500 font-mono">
                            Check: {src.availabilityInfo.confirmationDate}
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setAvailabilityTarget(prop);
                            setAvailConfirmed(true);
                            setAvailDate(
                              src.availabilityInfo.confirmationDate ||
                                new Date().toISOString().slice(0, 10)
                            );
                            setAvailNotes('');
                          }}
                          className="text-[10px] font-semibold text-[#144234] hover:underline flex items-center gap-1"
                        >
                          <CalendarCheck className="w-3 h-3" />
                          <span>Confirm / Update Availability</span>
                        </button>
                      </td>

                      <td className="py-3 px-4 space-y-1">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border ${
                            src.verificationTone === 'verified'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : src.verificationTone === 'rejected'
                                ? 'bg-rose-50 text-rose-800 border-rose-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {src.verificationTone === 'verified' ? (
                            <ShieldCheck className="w-3 h-3" />
                          ) : src.verificationTone === 'rejected' ? (
                            <XCircle className="w-3 h-3" />
                          ) : (
                            <Clock className="w-3 h-3" />
                          )}
                          <span>{src.badgeLabel}</span>
                        </span>
                        <div className="text-[10px] text-slate-400">
                          {prop.isPublished ? 'Visible in Search & Map' : 'Hidden from Public'}
                        </div>
                      </td>

                      <td className="py-3 px-4 text-right space-x-1 whitespace-nowrap">
                        {prop.approvalStatus !== 'approved' && (
                          <button
                            type="button"
                            onClick={() => {
                              setVerifyTarget({ prop, decision: 'approve' });
                              setVerifyNotes(
                                'Verified property address, rent, configuration, and source reference.'
                              );
                            }}
                            className="px-2 py-1 text-[10px] font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded"
                          >
                            Verify Details
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setVerifyTarget({
                              prop,
                              decision:
                                prop.approvalStatus === 'approved' ? 'changes_requested' : 'reject',
                            });
                            setVerifyNotes('');
                          }}
                          className="px-2 py-1 text-[10px] font-semibold bg-amber-100 hover:bg-amber-200 text-amber-900 rounded"
                        >
                          Review
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(prop)}
                          className="p-1.5 text-slate-500 hover:text-[#144234] hover:bg-slate-100 rounded"
                          title="Edit genuine listing"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenLogs(prop)}
                          className="p-1.5 text-slate-500 hover:text-[#144234] hover:bg-slate-100 rounded"
                          title="View audit trail"
                        >
                          <History className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(prop)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded"
                          title="Delete genuine property"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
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

      {/* Verify Property Details & Source Modal */}
      {verifyTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-2xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200 space-y-4 text-xs">
            <h3 className="text-base font-bold text-slate-900">
              Verify Details & Source: {verifyTarget.prop.name}
            </h3>
            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px]">
              Verifying approves the listing&apos;s <strong>details and source</strong> for Search/Recommendations/Map. Live vacancy remains unconfirmed until explicitly checked.
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 block">Moderation Decision</label>
              <select
                value={verifyTarget.decision}
                onChange={(e) =>
                  setVerifyTarget({
                    ...verifyTarget,
                    decision: e.target.value as any,
                  })
                }
                className="w-full p-2 rounded-lg border border-slate-300 bg-white"
              >
                <option value="approve">Verify Details & Source (Publish)</option>
                <option value="changes_requested">Request Changes (Keep Hidden)</option>
                <option value="reject">Reject Listing</option>
                <option value="pending">Reset to Pending Audit</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 block">Audit Notes</label>
              <textarea
                rows={3}
                value={verifyNotes}
                onChange={(e) => setVerifyNotes(e.target.value)}
                placeholder="Document what source details were checked..."
                className="w-full p-2 rounded-lg border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setVerifyTarget(null)}
                className="px-3 py-1.5 text-slate-600 hover:bg-slate-100 rounded-lg font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSubmitVerification}
                className="px-4 py-1.5 text-white bg-[#144234] hover:bg-[#1B5441] rounded-lg font-semibold"
              >
                Save Moderation Decision
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Availability Confirmation Modal */}
      {availabilityTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-2xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200 space-y-4 text-xs">
            <h3 className="text-base font-bold text-slate-900">
              Update Availability Confirmation: {availabilityTarget.name}
            </h3>
            <div className="space-y-2">
              <label className="font-semibold text-slate-700 block">Current Vacancy Status</label>
              <select
                value={availConfirmed ? 'available' : 'unconfirmed'}
                onChange={(e) => setAvailConfirmed(e.target.value === 'available')}
                className="w-full p-2 rounded-lg border border-slate-300 bg-white"
              >
                <option value="available">Confirmed Currently Available</option>
                <option value="unconfirmed">Mark Unconfirmed / Not Available</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 block">
                Availability Confirmation Date (YYYY-MM-DD)
              </label>
              <input
                type="date"
                value={availDate}
                onChange={(e) => setAvailDate(e.target.value)}
                className="w-full p-2 rounded-lg border border-slate-300 font-mono"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 block">Confirmation Notes</label>
              <input
                type="text"
                value={availNotes}
                onChange={(e) => setAvailNotes(e.target.value)}
                placeholder="e.g., Telephonic check with PG warden on date..."
                className="w-full p-2 rounded-lg border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAvailabilityTarget(null)}
                className="px-3 py-1.5 text-slate-600 hover:bg-slate-100 rounded-lg font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSubmitAvailability}
                className="px-4 py-1.5 text-white bg-[#144234] hover:bg-[#1B5441] rounded-lg font-semibold"
              >
                Save Availability Check
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Audit Trail Modal */}
      {logsProp && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-2xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl border border-slate-200 space-y-4 text-xs max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Genuine Listing Audit Trail</h3>
                <p className="text-slate-500">
                  {logsProp.name} ({logsProp.id})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLogsProp(null)}
                aria-label="Close audit trail modal"
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="overflow-y-auto space-y-2.5 flex-1">
              {isLoadingLogs ? (
                <div className="p-6 text-center text-slate-500">Loading audit logs...</div>
              ) : logsList.length === 0 ? (
                <div className="p-6 text-center text-slate-500">
                  No verification log entries recorded yet.
                </div>
              ) : (
                logsList.map((log) => (
                  <div
                    key={log.id}
                    className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-slate-800">
                      <div className="flex items-center gap-2">
                        {log.actionType && (
                          <span className="px-1.5 py-0.5 rounded bg-white border border-slate-300 font-mono text-[10px] text-[#144234]">
                            {log.actionType}
                          </span>
                        )}
                        <span>
                          {log.previousStatus || 'initial'} → {log.newStatus} ({log.previousApproval || 'initial'} → {log.newApproval})
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-400 font-mono">
                        {new Date(log.createdAt).toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div className="text-slate-600">{log.notes}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Genuine Listing Modal */}
      {editTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-2xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveEdit}
            className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-xl border border-slate-200 space-y-4 text-xs my-8 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Edit Genuine Listing: {editTarget.name}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Editing returns the listing to <strong>Pending Audit</strong> until an Admin re-approves details and source.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                aria-label="Close edit genuine listing modal"
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Property Name *</label>
                <input
                  type="text"
                  required
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  className="w-full p-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Category *</label>
                <select
                  value={editForm.category}
                  onChange={(e) => {
                    const nextCat = e.target.value as 'Student PG' | 'Residential';
                    setEditForm({
                      ...editForm,
                      category: nextCat,
                      bhkOrRoomSharing: nextCat === 'Student PG' ? 'Double Sharing' : '2 BHK',
                    });
                  }}
                  className="w-full p-2 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="Student PG">Student PG</option>
                  <option value="Residential">Residential</option>
                </select>
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Locality *</label>
                <input
                  type="text"
                  required
                  value={editForm.locality}
                  onChange={(e) => setEditForm({ ...editForm, locality: e.target.value })}
                  className="w-full p-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  {editForm.category === 'Student PG' ? 'PG Room Sharing *' : 'Residential BHK *'}
                </label>
                <select
                  value={editForm.bhkOrRoomSharing}
                  onChange={(e) =>
                    setEditForm({ ...editForm, bhkOrRoomSharing: e.target.value })
                  }
                  className="w-full p-2 rounded-lg border border-slate-300 bg-white"
                >
                  {editForm.category === 'Student PG' ? (
                    <>
                      <option value="Single Sharing">Single Sharing</option>
                      <option value="Double Sharing">Double Sharing</option>
                      <option value="Triple Sharing">Triple Sharing</option>
                      <option value="4 Sharing">4 Sharing</option>
                      <option value="Private Room">Private Room</option>
                    </>
                  ) : (
                    <>
                      <option value="1 RK">1 RK</option>
                      <option value="1 BHK">1 BHK</option>
                      <option value="2 BHK">2 BHK</option>
                      <option value="3 BHK">3 BHK</option>
                      <option value="4 BHK">4 BHK</option>
                    </>
                  )}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="font-semibold text-slate-700 block mb-1">Complete Address *</label>
                <input
                  type="text"
                  required
                  value={editForm.address}
                  onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                  className="w-full p-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Monthly Rent (₹) *</label>
                <input
                  type="number"
                  required
                  min={1000}
                  value={editForm.rent}
                  onChange={(e) => setEditForm({ ...editForm, rent: e.target.value })}
                  className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Security Deposit (₹) *</label>
                <input
                  type="number"
                  required
                  min={0}
                  value={editForm.deposit}
                  onChange={(e) => setEditForm({ ...editForm, deposit: e.target.value })}
                  className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Furnishing *</label>
                <select
                  value={editForm.furnishing}
                  onChange={(e) =>
                    setEditForm({ ...editForm, furnishing: e.target.value as any })
                  }
                  className="w-full p-2 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="Fully Furnished">Fully Furnished</option>
                  <option value="Semi-Furnished">Semi-Furnished</option>
                  <option value="Unfurnished">Unfurnished</option>
                </select>
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Area (sq.ft, 0 if unknown)</label>
                <input
                  type="number"
                  min={0}
                  value={editForm.areaSqFt}
                  onChange={(e) => setEditForm({ ...editForm, areaSqFt: e.target.value })}
                  className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Latitude (Bengaluru 12.60–13.35)</label>
                <input
                  type="text"
                  value={editForm.latitude}
                  onChange={(e) => setEditForm({ ...editForm, latitude: e.target.value })}
                  className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Longitude (Bengaluru 77.25–78.00)</label>
                <input
                  type="text"
                  value={editForm.longitude}
                  onChange={(e) => setEditForm({ ...editForm, longitude: e.target.value })}
                  className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Source Name *</label>
                <input
                  type="text"
                  required
                  value={editForm.sourceName}
                  onChange={(e) => setEditForm({ ...editForm, sourceName: e.target.value })}
                  className="w-full p-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Source URL *</label>
                <input
                  type="url"
                  required
                  value={editForm.sourceUrl}
                  onChange={(e) => setEditForm({ ...editForm, sourceUrl: e.target.value })}
                  className="w-full p-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Availability Check Date *</label>
                <input
                  type="date"
                  required
                  value={editForm.availabilityConfirmationDate}
                  onChange={(e) =>
                    setEditForm({ ...editForm, availabilityConfirmationDate: e.target.value })
                  }
                  className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Nearest Hub</label>
                <input
                  type="text"
                  value={editForm.nearestHub}
                  onChange={(e) => setEditForm({ ...editForm, nearestHub: e.target.value })}
                  className="w-full p-2 rounded-lg border border-slate-300"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="font-semibold text-slate-700 block mb-1">Amenities (semicolon separated) *</label>
                <input
                  type="text"
                  required
                  value={editForm.amenitiesText}
                  onChange={(e) => setEditForm({ ...editForm, amenitiesText: e.target.value })}
                  className="w-full p-2 rounded-lg border border-slate-300"
                />
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="edit-contact-consent"
                  type="checkbox"
                  checked={editForm.contactConsent}
                  onChange={(e) =>
                    setEditForm({
                      ...editForm,
                      contactConsent: e.target.checked,
                      contactInfo: e.target.checked ? editForm.contactInfo : '',
                    })
                  }
                />
                <label htmlFor="edit-contact-consent" className="font-semibold text-slate-700">
                  Explicit Contact Consent Granted
                </label>
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Consented Contact</label>
                <input
                  type="text"
                  disabled={!editForm.contactConsent}
                  value={editForm.contactInfo}
                  onChange={(e) => setEditForm({ ...editForm, contactInfo: e.target.value })}
                  placeholder={editForm.contactConsent ? '+91-...' : 'Withheld without consent'}
                  className="w-full p-2 rounded-lg border border-slate-300 disabled:bg-slate-100"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="font-semibold text-slate-700 block mb-1">Description</label>
                <textarea
                  rows={2}
                  value={editForm.description}
                  onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                  className="w-full p-2 rounded-lg border border-slate-300"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="font-semibold text-slate-700 block mb-1">Audit Edit Notes</label>
                <input
                  type="text"
                  value={editForm.notes}
                  onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                  placeholder="Describe why listing details were corrected..."
                  className="w-full p-2 rounded-lg border border-slate-300"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="px-3 py-1.5 text-slate-600 hover:bg-slate-100 rounded-lg font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingEdit}
                className="px-4 py-1.5 text-white bg-[#144234] hover:bg-[#1B5441] disabled:opacity-60 rounded-lg font-semibold"
              >
                {isSavingEdit ? 'Saving...' : 'Save Changes & Queue Audit'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-2xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200 space-y-4 text-xs">
            <div className="flex items-center gap-3 text-rose-600">
              <AlertTriangle className="w-6 h-6" />
              <h3 className="text-base font-bold text-slate-900">Delete Imported Listing?</h3>
            </div>
            <p className="text-slate-600">
              Remove <strong>{deleteTarget.name}</strong> ({deleteTarget.id}) from the genuine property collection?
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-3 py-1.5 text-slate-600 hover:bg-slate-100 rounded-lg font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-1.5 text-white bg-rose-600 hover:bg-rose-700 rounded-lg font-semibold"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
