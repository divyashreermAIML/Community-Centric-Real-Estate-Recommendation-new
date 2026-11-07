import { Property, RecommendationPreferences, VerificationStatus } from '../types/property';
import { INITIAL_PROPERTIES } from '../data/initialProperties';

const PROPERTIES_STORAGE_KEY = 'creds_bengaluru_properties_v1';
const PREFERENCES_STORAGE_KEY = 'creds_user_preferences_v1';
const COMPARE_STORAGE_KEY = 'creds_compare_ids_v1';

export const DEFAULT_PREFERENCES: RecommendationPreferences = {
  userType: 'Student',
  preferredCategory: 'All',
  targetLocality: 'All Localities',
  minBudget: 5000,
  maxBudget: 60000,
  maxDistanceKm: 3.5,
  requiredAmenities: ['High-Speed WiFi', 'Power Backup'],
  requiresMetro: false,
  minCommunityScore: 75,
  weights: {
    budget: 30,
    location: 25,
    amenities: 20,
    transport: 15,
    community: 10
  }
};

export const getStoredProperties = (): Property[] => {
  try {
    const raw = localStorage.getItem(PROPERTIES_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(PROPERTIES_STORAGE_KEY, JSON.stringify(INITIAL_PROPERTIES));
      return INITIAL_PROPERTIES;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      localStorage.setItem(PROPERTIES_STORAGE_KEY, JSON.stringify(INITIAL_PROPERTIES));
      return INITIAL_PROPERTIES;
    }
    return parsed;
  } catch (err) {
    console.error('Failed reading properties from storage', err);
    return INITIAL_PROPERTIES;
  }
};

export const saveProperties = (properties: Property[]) => {
  try {
    localStorage.setItem(PROPERTIES_STORAGE_KEY, JSON.stringify(properties));
    window.dispatchEvent(new CustomEvent('properties-updated', { detail: properties }));
  } catch (err) {
    console.error('Failed saving properties to storage', err);
  }
};

export const addProperty = (newPropData: Omit<Property, 'id' | 'createdAt'>): Property => {
  const current = getStoredProperties();
  const newId = `PROP-BLR-${String(current.length + 1).padStart(3, '0')}`;
  const newProperty: Property = {
    ...newPropData,
    id: newId,
    createdAt: new Date().toISOString(),
    isCustomAdded: true
  };
  const updated = [newProperty, ...current];
  saveProperties(updated);
  return newProperty;
};

export const updateProperty = (updatedProp: Property) => {
  const current = getStoredProperties();
  const next = current.map(p => (p.id === updatedProp.id ? updatedProp : p));
  saveProperties(next);
};

export const deleteProperty = (id: string) => {
  const current = getStoredProperties();
  const next = current.filter(p => p.id !== id);
  saveProperties(next);
};

export const updateVerificationStatus = (id: string, status: VerificationStatus) => {
  const current = getStoredProperties();
  const next = current.map(p => (p.id === id ? { ...p, verificationStatus: status } : p));
  saveProperties(next);
};

export const resetToDefaultData = (): Property[] => {
  localStorage.setItem(PROPERTIES_STORAGE_KEY, JSON.stringify(INITIAL_PROPERTIES));
  window.dispatchEvent(new CustomEvent('properties-updated', { detail: INITIAL_PROPERTIES }));
  return INITIAL_PROPERTIES;
};

// Preferences Storage
export const getStoredPreferences = (): RecommendationPreferences => {
  try {
    const raw = localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    return { ...DEFAULT_PREFERENCES, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PREFERENCES;
  }
};

export const saveStoredPreferences = (prefs: RecommendationPreferences) => {
  try {
    localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(prefs));
    window.dispatchEvent(new CustomEvent('preferences-updated', { detail: prefs }));
  } catch (err) {
    console.error('Failed saving preferences', err);
  }
};

// Comparison Selection Storage
export const getCompareIds = (): string[] => {
  try {
    const raw = localStorage.getItem(COMPARE_STORAGE_KEY);
    if (!raw) {
      // Default initial comparison: first two properties
      return ['PROP-BLR-001', 'PROP-BLR-002'];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : ['PROP-BLR-001', 'PROP-BLR-002'];
  } catch {
    return ['PROP-BLR-001', 'PROP-BLR-002'];
  }
};

export const saveCompareIds = (ids: string[]) => {
  try {
    localStorage.setItem(COMPARE_STORAGE_KEY, JSON.stringify(ids));
    window.dispatchEvent(new CustomEvent('compare-updated', { detail: ids }));
  } catch (err) {
    console.error('Failed saving compare list', err);
  }
};
