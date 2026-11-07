import { Property, RecommendationPreferences, RecommendationResult, ScoreSubFactor } from '../types/property';

/**
 * Multi-Criteria Decision Analysis (MCDA) Rule-Based Recommendation Engine
 *
 * Implements a weighted additive scoring model (Simple Additive Weighting - SAW):
 * Final Suitability Score = W_budget * S_budget + W_loc * S_loc + W_amen * S_amen + W_trans * S_trans + W_comm * S_comm
 *
 * Designed for academic transparency with deterministic, explainable calculations.
 */
export const calculatePropertySuitability = (
  property: Property,
  prefs: RecommendationPreferences
): RecommendationResult => {
  const { weights } = prefs;
  const wBudget = weights.budget / 100;
  const wLocation = weights.location / 100;
  const wAmenities = weights.amenities / 100;
  const wTransport = weights.transport / 100;
  const wCommunity = weights.community / 100;

  // 1. BUDGET FACTOR (Default 30%)
  let budgetScore = 100;
  let budgetExplanation = '';

  if (property.rent <= prefs.maxBudget && property.rent >= prefs.minBudget) {
    // Within budget range: higher score if price leaves comfortable headroom
    const budgetSpan = prefs.maxBudget - prefs.minBudget;
    const headroomRatio = budgetSpan > 0 ? (prefs.maxBudget - property.rent) / budgetSpan : 0.5;
    budgetScore = Math.min(100, Math.round(85 + headroomRatio * 15));
    const savings = prefs.maxBudget - property.rent;
    budgetExplanation = `Rent (₹${property.rent.toLocaleString('en-IN')}) is within budget ceiling with ₹${savings.toLocaleString('en-IN')} monthly buffer.`;
  } else if (property.rent > prefs.maxBudget) {
    const excess = property.rent - prefs.maxBudget;
    const excessPercent = (excess / prefs.maxBudget) * 100;
    budgetScore = Math.max(0, Math.round(100 - excessPercent * 2.2));
    budgetExplanation = `Rent exceeds max budget by ₹${excess.toLocaleString('en-IN')} (+${excessPercent.toFixed(1)}%). Score penalized proportionally.`;
  } else {
    // Below minimum budget (often smaller or unshared)
    budgetScore = 88;
    budgetExplanation = `Rent (₹${property.rent.toLocaleString('en-IN')}) is below minimum target budget of ₹${prefs.minBudget.toLocaleString('en-IN')}.`;
  }

  const budgetSubFactor: ScoreSubFactor = {
    rawScore: budgetScore,
    weightPercentage: weights.budget,
    weightedContribution: Math.round(budgetScore * wBudget * 10) / 10,
    explanation: budgetExplanation
  };

  // 2. LOCATION PROXIMITY & LOCALITY MATCH (Default 25%)
  let locationScore = 100;
  let locationExplanation = '';

  const isTargetLocality = prefs.targetLocality === 'All Localities' || 
    property.locality.toLowerCase() === prefs.targetLocality.toLowerCase();

  const distanceRatio = property.distance / Math.max(0.5, prefs.maxDistanceKm);

  if (distanceRatio <= 0.3) {
    locationScore = 100;
  } else if (distanceRatio <= 1.0) {
    locationScore = Math.round(100 - (distanceRatio - 0.3) * 35);
  } else {
    // Exceeds distance limit
    const excessDistRatio = distanceRatio - 1.0;
    locationScore = Math.max(10, Math.round(75 - excessDistRatio * 50));
  }

  if (isTargetLocality && prefs.targetLocality !== 'All Localities') {
    locationScore = Math.min(100, locationScore + 10);
    locationExplanation = `Direct match in ${property.locality} (${property.distance} km from key transit hub ${property.nearestHub}).`;
  } else if (prefs.targetLocality !== 'All Localities') {
    locationScore = Math.max(15, locationScore - 15);
    locationExplanation = `Located in ${property.locality} instead of preferred ${prefs.targetLocality} (${property.distance} km away).`;
  } else {
    locationExplanation = `Proximity: ${property.distance} km from ${property.nearestHub} (Target ceiling: ${prefs.maxDistanceKm} km).`;
  }

  const locationSubFactor: ScoreSubFactor = {
    rawScore: locationScore,
    weightPercentage: weights.location,
    weightedContribution: Math.round(locationScore * wLocation * 10) / 10,
    explanation: locationExplanation
  };

  // 3. AMENITIES MATCH (Default 20%)
  const matchedAmenities: string[] = [];
  const missingAmenities: string[] = [];
  let amenitiesScore = 80;
  let amenitiesExplanation = '';

  if (prefs.requiredAmenities.length > 0) {
    prefs.requiredAmenities.forEach(req => {
      const found = property.amenities.some(a => a.toLowerCase().includes(req.toLowerCase()));
      if (found) {
        matchedAmenities.push(req);
      } else {
        missingAmenities.push(req);
      }
    });

    const matchRatio = matchedAmenities.length / prefs.requiredAmenities.length;
    amenitiesScore = Math.round(matchRatio * 100);
    amenitiesExplanation = `Matched ${matchedAmenities.length} of ${prefs.requiredAmenities.length} required amenities (${matchedAmenities.join(', ') || 'None'}).`;
  } else {
    // If user specified none, score based on total amenity depth (normalized to 9)
    amenitiesScore = Math.min(100, Math.round((property.amenities.length / 8) * 100));
    amenitiesExplanation = `High utility profile with ${property.amenities.length} bundled amenities.`;
  }

  const amenitiesSubFactor = {
    rawScore: amenitiesScore,
    weightPercentage: weights.amenities,
    weightedContribution: Math.round(amenitiesScore * wAmenities * 10) / 10,
    explanation: amenitiesExplanation,
    matched: matchedAmenities,
    missing: missingAmenities
  };

  // 4. PUBLIC TRANSPORT ACCESSIBILITY (Default 15%)
  let transportScore = 70;
  let transportExplanation = '';

  const metroDist = property.transport.distanceToMetroKm;
  if (property.transport.metroConnectivity) {
    if (metroDist <= 0.6) {
      transportScore = 100;
      transportExplanation = `Outstanding metro access: ${metroDist} km to ${property.transport.nearestMetroStation}. ${property.transport.busStopProximity}.`;
    } else if (metroDist <= 1.5) {
      transportScore = 88;
      transportExplanation = `Good metro connectivity: ${metroDist} km to ${property.transport.nearestMetroStation}. ${property.transport.busStopProximity}.`;
    } else {
      transportScore = 75;
      transportExplanation = `Feeder metro accessible at ${metroDist} km (${property.transport.nearestMetroStation}).`;
    }
  } else {
    transportScore = 55;
    transportExplanation = `No dedicated metro corridor. Dependent on BMTC bus and cabs (${property.transport.busStopProximity}).`;
  }

  if (prefs.requiresMetro && (!property.transport.metroConnectivity || metroDist > 2.0)) {
    transportScore = Math.max(20, transportScore - 25);
    transportExplanation += ` (User required close metro; penalized).`;
  }

  const transportSubFactor: ScoreSubFactor = {
    rawScore: transportScore,
    weightPercentage: weights.transport,
    weightedContribution: Math.round(transportScore * wTransport * 10) / 10,
    explanation: transportExplanation
  };

  // 5. COMMUNITY LIVING INDEX (Default 10%)
  const communityScore = property.communityScore;
  const communityExplanation = `Empirical community rating of ${communityScore}/100 (Safety: ${property.communityBreakdown.safetyAndLighting}, Walkability: ${property.communityBreakdown.walkabilityAndTransit}, Social: ${property.communityBreakdown.socialAndDining}).`;

  const communitySubFactor: ScoreSubFactor = {
    rawScore: communityScore,
    weightPercentage: weights.community,
    weightedContribution: Math.round(communityScore * wCommunity * 10) / 10,
    explanation: communityExplanation
  };

  // AGGREGATE WEIGHTED SUM
  const totalSuitability = Math.round(
    (budgetSubFactor.weightedContribution +
      locationSubFactor.weightedContribution +
      amenitiesSubFactor.weightedContribution +
      transportSubFactor.weightedContribution +
      communitySubFactor.weightedContribution) *
      10
  ) / 10;

  // KEY HIGHLIGHTS GENERATOR
  const highlights: string[] = [];
  if (budgetScore >= 95) highlights.push('Optimal Budget Match');
  if (locationScore >= 90) highlights.push(`Prime Hub Proximity (${property.distance} km)`);
  if (transportScore >= 90) highlights.push('Immediate Metro Walking Distance');
  if (communityScore >= 90) highlights.push('Top-Tier Community Rating (90+)');
  if (matchedAmenities.length >= 2) highlights.push(`All ${matchedAmenities.length} Priority Amenities Available`);
  if (highlights.length === 0) highlights.push('Balanced Multi-Criteria Profile');

  return {
    property,
    suitabilityScore: Math.min(100, Math.max(0, totalSuitability)),
    rank: 0,
    breakdown: {
      budget: budgetSubFactor,
      location: locationSubFactor,
      amenities: amenitiesSubFactor,
      transport: transportSubFactor,
      community: communitySubFactor
    },
    keyHighlights: highlights.slice(0, 3)
  };
};

/**
 * Ranks all matching properties given user preference criteria
 */
export const rankProperties = (
  properties: Property[],
  prefs: RecommendationPreferences
): RecommendationResult[] => {
  // 1. Initial category filter if user explicitly selected a single category
  let candidateProperties = properties;
  if (prefs.preferredCategory !== 'All') {
    candidateProperties = properties.filter(p => p.category === prefs.preferredCategory);
  }

  // 2. Score each candidate property
  const scored = candidateProperties.map(prop => calculatePropertySuitability(prop, prefs));

  // 3. Sort descending by suitability score
  scored.sort((a, b) => b.suitabilityScore - a.suitabilityScore);

  // 4. Assign ranks 1..N
  return scored.map((item, idx) => ({
    ...item,
    rank: idx + 1
  }));
};
