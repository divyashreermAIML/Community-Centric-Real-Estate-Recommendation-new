export type PropertyCategory = 'Student PG' | 'Residential' | 'Commercial';

export type VerificationStatus = 'Demo Verified' | 'Pending Audit' | 'Academic Dataset';

export interface TransportDetails {
  metroConnectivity: boolean;
  nearestMetroStation: string;
  distanceToMetroKm: number;
  busStopProximity: string;
  cabsAvailability: 'High' | 'Moderate' | 'Good';
}

export interface CommunityBreakdown {
  safetyAndLighting: number; // 0 - 100
  walkabilityAndTransit: number; // 0 - 100
  socialAndDining: number; // 0 - 100
  civicInfrastructure: number; // 0 - 100
  noiseAndCleanliness: number; // 0 - 100
}

export interface PropertySpecs {
  areaSqFt: number;
  occupancyOrType: string;
  furnishing: 'Fully Furnished' | 'Semi-Furnished' | 'Unfurnished' | 'Plug & Play Commercial';
}

export interface Property {
  id: string;
  name: string;
  category: PropertyCategory;
  location: string; // e.g. "Koramangala 4th Block"
  locality: string; // e.g. "Koramangala"
  rent: number; // monthly in INR
  deposit: number;
  distance: number; // distance in km to nearest academic/business core
  nearestHub: string; // e.g. "Christ University & Sony World"
  amenities: string[];
  transport: TransportDetails;
  communityScore: number; // 0 - 100 aggregate
  communityBreakdown: CommunityBreakdown;
  verificationStatus: VerificationStatus;
  coordinates: [number, number]; // [lat, lng]
  imageUrl: string;
  description: string;
  specs: PropertySpecs;
  createdAt: string;
  isCustomAdded?: boolean;
}

export interface RecommendationPreferences {
  userType: 'Student' | 'Working Professional' | 'Family' | 'Startup / Business';
  preferredCategory: PropertyCategory | 'All';
  targetLocality: string;
  minBudget: number;
  maxBudget: number;
  maxDistanceKm: number;
  requiredAmenities: string[];
  requiresMetro: boolean;
  minCommunityScore: number;
  // Dynamic factor weights (must sum to 100)
  weights: {
    budget: number; // default 30
    location: number; // default 25
    amenities: number; // default 20
    transport: number; // default 15
    community: number; // default 10
  };
}

export interface ScoreSubFactor {
  rawScore: number; // 0-100
  weightPercentage: number;
  weightedContribution: number;
  explanation: string;
}

export interface RecommendationResult {
  property: Property;
  suitabilityScore: number; // 0-100
  rank: number;
  breakdown: {
    budget: ScoreSubFactor;
    location: ScoreSubFactor;
    amenities: ScoreSubFactor & { matched: string[]; missing: string[] };
    transport: ScoreSubFactor;
    community: ScoreSubFactor;
  };
  keyHighlights: string[];
}
