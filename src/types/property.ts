import type { PropertyCurrentMarketBenchmark } from '../utils/currentMarketBenchmark.ts';

export type PropertyCategory = 'Student PG' | 'Residential' | 'Commercial';

export type VerificationStatus =
  | 'Demo Verified'
  | 'Pending Audit'
  | 'Academic Dataset'
  | 'Verified'
  | 'Rejected';

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'changes_requested';

export type DataSourceType = 'sample' | 'verified' | 'aggregate';

export type PropertySourceCategory =
  | 'sample_dataset'
  | 'historical_dataset'
  | 'owner_submitted'
  | 'agent_submitted'
  | 'verified_source';

export interface PropertySourceDetails {
  sourceCategory: PropertySourceCategory;
  sourceName: string;
  submitterType?:
    | 'system_sample'
    | 'historical_dataset'
    | 'owner'
    | 'agent'
    | 'verified_partner';
  referenceOrReraId?: string;
  sourceUrl?: string;
  datasetDate?: string;
  communityDataStatus?: 'measured' | 'unknown';
  verificationNotes?: string;
  lastVerifiedAt?: string;
  lastUpdatedAt?: string;
  isGenuineManualImport?: boolean;
  availabilityConfirmationDate?: string;
  isCurrentlyAvailable?: boolean;
  availabilityConfirmedAt?: string;
  contactConsent?: boolean;
  contactInfo?: string;
  csvBatchId?: string;
}

export interface TransportDetails {
  metroConnectivity: boolean;
  nearestMetroStation: string;
  distanceToMetroKm: number;
  busStopProximity: string;
  cabsAvailability: 'High' | 'Moderate' | 'Good';
  transportDataStatus?: 'measured' | 'unknown';
}

export interface CommunityBreakdown {
  safetyAndLighting: number; // 0 - 100
  walkabilityAndTransit: number; // 0 - 100
  socialAndDining: number; // 0 - 100
  civicInfrastructure: number; // 0 - 100
  noiseAndCleanliness: number; // 0 - 100
  status?: 'measured' | 'unknown';
}

export interface HistoricalDatasetMetadata {
  isHistorical: true;
  availabilityStatus: 'historical_not_available';
  sourceFile: string;
  datasetCity: string;
  postedOn: string;
  bhk: number;
  sizeSqFt: number;
  floor: string;
  areaType: string;
  areaLocality: string;
  furnishingStatus: string;
  tenantPreferred: string;
  bathrooms: number;
  pointOfContact: string;
  coordinatesAvailable: false;
  communityDataStatus: 'unknown';
  amenitiesAvailable: false;
  depositAvailable: false;
  imageAvailable: false;
}

export type TransactionType = 'Rent' | 'Buy';

export type MarketplaceCategory =
  | 'Residential Apartments'
  | 'Independent Houses & Villas'
  | 'PG & Co-Living'
  | 'Commercial Office Spaces'
  | 'Shops & Retail Spaces'
  | 'Plots & Land'
  | 'Industrial Properties';

export interface VirtualTourScene {
  id: string;
  title: string;
  caption?: string;
  imageUrl: string;
  isPanorama?: boolean;
  defaultYaw?: number;
}

export interface VirtualTourSpec {
  hasPanorama: boolean;
  isSampleMedia: boolean;
  label: string;
  scenes: VirtualTourScene[];
}

export interface PropertySpecs {
  areaSqFt: number;
  occupancyOrType: string;
  furnishing: 'Fully Furnished' | 'Semi-Furnished' | 'Unfurnished' | 'Plug & Play Commercial';
  residentialBhk?: string | null;
  pgRoomSharing?: string | null;
  historicalDataset?: HistoricalDatasetMetadata;
  transactionType?: TransactionType;
  marketplaceCategory?: MarketplaceCategory;
  salePriceInr?: number | null;
  pricePerSqFt?: number | null;
  plotDimensions?: string | null;
  galleryImages?: string[];
  virtualTour?: VirtualTourSpec;
  providerType?: string;
}

export interface Property {
  id: string;
  ownerId?: string | null;
  name: string;
  category: PropertyCategory;
  location: string; // e.g. "Koramangala 4th Block"
  locality: string; // e.g. "Koramangala"
  rent: number; // monthly in INR (or estimated benchmark monthly equivalent for Buy)
  deposit: number;
  distance: number; // distance in km to nearest academic/business core
  nearestHub: string; // e.g. "Christ University & Sony World"
  amenities: string[];
  transport: TransportDetails;
  communityScore: number; // 0 - 100 aggregate
  communityBreakdown: CommunityBreakdown;
  verificationStatus: VerificationStatus;
  approvalStatus?: ApprovalStatus;
  isPublished?: boolean;
  isPrivate?: boolean;
  dataSourceType?: DataSourceType;
  isSample?: boolean;
  sourceDetails?: PropertySourceDetails;
  coordinates: [number, number]; // [lat, lng]
  imageUrl: string;
  description: string;
  specs: PropertySpecs;
  createdAt: string;
  updatedAt?: string;
  isCustomAdded?: boolean;
}

export type PreferredBhkOption = 'Any' | '1 BHK' | '2 BHK' | '3 BHK' | '3+ BHK';

export type PreferredFurnishingOption =
  | 'Any'
  | 'Furnished'
  | 'Semi-Furnished'
  | 'Unfurnished';

export interface RecommendationPreferences {
  userType: 'Student' | 'Working Professional' | 'Family' | 'Startup / Business';
  preferredCategory: PropertyCategory | 'All';
  preferredTransactionType?: TransactionType | 'All';
  preferredMarketplaceCategory?: MarketplaceCategory | 'All';
  targetLocality: string;
  minBudget: number;
  maxBudget: number;
  maxDistanceKm: number;
  requiredAmenities: string[];
  requiresMetro: boolean;
  minCommunityScore: number;
  preferredBhk?: PreferredBhkOption;
  preferredFurnishing?: PreferredFurnishingOption;
  strictLocality?: boolean;
  strictCategory?: boolean;
  strictBudget?: boolean;
  updatedAt?: string;
  // Dynamic factor weights (normalized automatically)
  weights: {
    budget: number; // default 30
    location: number; // default 25
    amenities: number; // default 20
    transport: number; // default 15
    community: number; // default 10
  };
}

export interface ScoreSubFactor {
  rawScore: number | null; // 0-100 when evaluated, null when data is unknown/unavailable
  isUnknown?: boolean;
  weightPercentage: number;
  weightedContribution: number;
  explanation: string;
}

export interface HybridMlValuation {
  predictedRent: number;
  intervalLow: number;
  intervalHigh: number;
  actualRent: number | null;
  differenceAmount: number | null;
  differencePercent: number | null;
  valuationStatus: 'below_estimate' | 'near_estimate' | 'above_estimate' | 'no_actual_rent';
  valuationLabel: string;
  domainApplicability: 'direct_residential' | 'non_residential_reference';
  domainNote: string;
  priceFairnessScore: number;
  hybridAdjustmentPoints: number;
  explanation: string;
  modelName: string;
  modelR2: number;
  modelMaeInr: number;
}

export interface ExplainableSummary {
  narrative: string;
  confidenceLevel: 'High' | 'Moderate' | 'Partial Data';
  confidenceReason: string;
  dataFreshnessLabel: string;
  methodologyNote: string;
  tradeOffs: string[];
}

export interface RecommendationResult {
  property: Property;
  suitabilityScore: number; // 0-100 (Hybrid MCDA + ML when ML valuation is attached)
  mcdaBaseScore?: number; // Pure deterministic MCDA 0-100 score before bounded ML adjustment
  mlValuation?: HybridMlValuation;
  currentMarketComparison?: PropertyCurrentMarketBenchmark | null;
  explainableSummary?: ExplainableSummary;
  rank: number;
  matchType: 'exact' | 'over_budget_alternative' | 'partial_alternative';
  budgetStatus: 'within_budget' | 'below_min_budget' | 'over_budget' | 'unknown';
  budgetExcessAmount: number;
  budgetExcessPercent: number;
  extractedBhk: number | null;
  propertyTypeLabel: string;
  bhkMatch: boolean;
  furnishingMatch: boolean;
  communityThresholdMet: boolean;
  localityMatch?: boolean;
  categoryMatch?: boolean;
  relaxedConstraints?: string[];
  communityDataStatus: 'sample' | 'verified' | 'pending' | 'unknown';
  communityStatusLabel: string;
  unknownFactors: string[];
  evaluatedFactors: string[];
  rankingReasons: string[];
  mismatchReasons: string[];
  breakdown: {
    budget: ScoreSubFactor;
    location: ScoreSubFactor;
    amenities: ScoreSubFactor & { matched: string[]; missing: string[] };
    transport: ScoreSubFactor;
    community: ScoreSubFactor;
  };
  keyHighlights: string[];
}
