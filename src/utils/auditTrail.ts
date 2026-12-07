export type AuditEventType =
  | 'Submitted'
  | 'Approved'
  | 'Rejected'
  | 'Changes Requested'
  | 'Returned to Pending'
  | 'Published'
  | 'Unpublished'
  | 'Moderation Update';

export interface AuditLogShape {
  previousStatus: string | null;
  newStatus: string;
  previousApproval: string | null;
  newApproval: string;
  previousPublished?: boolean | null;
  newPublished?: boolean | null;
  notes: string;
  createdAt?: string;
}

export interface PublicationTransitionDisplay {
  hasPublicationTransition: boolean;
  isLegacyUnavailable: boolean;
  previousLabel: string;
  newLabel: string;
  summaryText: string;
}

export function classifyAuditLogEvent(log: AuditLogShape): AuditEventType {
  const prevApp = log.previousApproval ?? null;
  const prevStatus = log.previousStatus ?? null;
  const nextApp = log.newApproval;
  const prevPub = typeof log.previousPublished === 'boolean' ? log.previousPublished : null;
  const nextPub = typeof log.newPublished === 'boolean' ? log.newPublished : null;
  const notes = String(log.notes || '');

  if (prevApp === null && prevStatus === null) {
    return 'Submitted';
  }

  if (nextApp === 'rejected') {
    return 'Rejected';
  }

  if (nextApp === 'changes_requested') {
    return 'Changes Requested';
  }

  if (nextApp === 'pending' && prevApp !== null) {
    return 'Returned to Pending';
  }

  if (nextApp === 'approved' && prevApp !== 'approved') {
    return 'Approved';
  }

  if (prevApp === 'approved' && nextApp === 'approved') {
    if (prevPub === false && nextPub === true) {
      return 'Published';
    }
    if (prevPub === true && nextPub === false) {
      return 'Unpublished';
    }
    if (prevPub === null || nextPub === null) {
      if (/\bunpublish/i.test(notes)) return 'Unpublished';
      if (/\bpublish/i.test(notes)) return 'Published';
      return 'Approved';
    }
    if (prevStatus !== log.newStatus) {
      return 'Approved';
    }
    return 'Moderation Update';
  }

  if (prevPub === true && nextPub === false) {
    return 'Unpublished';
  }
  if (prevPub === false && nextPub === true) {
    return 'Published';
  }

  return 'Moderation Update';
}

export function getPublicationTransitionDisplay(log: {
  previousPublished?: boolean | null;
  newPublished?: boolean | null;
}): PublicationTransitionDisplay {
  const hasPrev = typeof log.previousPublished === 'boolean';
  const hasNext = typeof log.newPublished === 'boolean';

  if (hasPrev && hasNext) {
    const previousLabel = log.previousPublished ? 'Published' : 'Unpublished';
    const newLabel = log.newPublished ? 'Published' : 'Unpublished';
    return {
      hasPublicationTransition: true,
      isLegacyUnavailable: false,
      previousLabel,
      newLabel,
      summaryText: `${previousLabel} → ${newLabel}`,
    };
  }

  if ((log.previousPublished === null || log.previousPublished === undefined) && hasNext) {
    const newLabel = log.newPublished ? 'Published' : 'Unpublished';
    return {
      hasPublicationTransition: true,
      isLegacyUnavailable: false,
      previousLabel: 'Initial',
      newLabel,
      summaryText: `Initial → ${newLabel}`,
    };
  }

  return {
    hasPublicationTransition: false,
    isLegacyUnavailable: true,
    previousLabel: 'Unavailable',
    newLabel: 'Unavailable',
    summaryText: 'Legacy record — publication transition unavailable',
  };
}

export function sortAuditLogsNewestFirst<T extends { createdAt: string }>(logs: T[]): T[] {
  return [...logs].sort((a, b) => {
    const tb = Date.parse(b.createdAt || '') || 0;
    const ta = Date.parse(a.createdAt || '') || 0;
    return tb - ta;
  });
}

export function formatAuditTimestamp(isoString: string): string {
  const parsed = Date.parse(isoString);
  if (!Number.isFinite(parsed)) {
    return isoString || 'Unknown timestamp';
  }
  return new Date(parsed).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

export function formatAuditActorRole(role: string | null | undefined): string {
  if (role === 'admin') return 'Administrator';
  if (role === 'owner') return 'Property Provider';
  if (role === 'user') return 'Property Seeker';
  return 'Unavailable';
}
