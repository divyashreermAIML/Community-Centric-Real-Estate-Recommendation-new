import React, { useState } from 'react';
import { Property, PropertyCategory, VerificationStatus } from '../types/property';
import { 
  addProperty, 
  updateProperty, 
  deleteProperty, 
  updateVerificationStatus, 
  resetToDefaultData 
} from '../utils/storage';
import { BENGALURU_LOCALITIES, ALL_AVAILABLE_AMENITIES } from '../data/initialProperties';
import { 
  SlidersHorizontal, 
  Plus, 
  Edit3, 
  Trash2, 
  RotateCcw, 
  Check, 
  X, 
  ShieldCheck, 
  AlertTriangle,
  Building,
  Save
} from 'lucide-react';
import { 
  resolvePropertyImageUrl, 
  CATEGORY_FALLBACK_IMAGES, 
  DEFAULT_FALLBACK_IMAGE 
} from '../utils/imageUtils';

interface ManagementPageProps {
  properties: Property[];
  onPropertiesChanged: (props: Property[]) => void;
  onSelectProperty: (prop: Property) => void;
}

export const ManagementPage: React.FC<ManagementPageProps> = ({
  properties,
  onPropertiesChanged,
  onSelectProperty
}) => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProperty, setEditingProperty] = useState<Property | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Form states
  const [name, setName] = useState('');
  const [category, setCategory] = useState<PropertyCategory>('Student PG');
  const [locality, setLocality] = useState('Koramangala');
  const [location, setLocation] = useState('');
  const [rent, setRent] = useState(15000);
  const [deposit, setDeposit] = useState(30000);
  const [distance, setDistance] = useState(1.2);
  const [nearestHub, setNearestHub] = useState('');
  const [amenities, setAmenities] = useState<string[]>(['High-Speed WiFi', 'Power Backup']);
  const [metroConnectivity, setMetroConnectivity] = useState(true);
  const [nearestMetroStation, setNearestMetroStation] = useState('');
  const [distanceToMetroKm, setDistanceToMetroKm] = useState(1.0);
  const [busStopProximity, setBusStopProximity] = useState('100m from Main Road');
  const [communityScore, setCommunityScore] = useState(85);
  const [verificationStatus, setVerificationStatus] = useState<VerificationStatus>('Academic Dataset');
  const [areaSqFt, setAreaSqFt] = useState(250);
  const [occupancyOrType, setOccupancyOrType] = useState('Double Sharing Room');
  const [furnishing, setFurnishing] = useState<'Fully Furnished' | 'Semi-Furnished' | 'Unfurnished' | 'Plug & Play Commercial'>('Fully Furnished');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('/images/bengaluru_student_pg_1794064061182.jpg');

  // Open modal for Create
  const handleOpenCreate = () => {
    setEditingProperty(null);
    setName('');
    setCategory('Student PG');
    setLocality('Koramangala');
    setLocation('5th Block, Koramangala, Bengaluru');
    setRent(14000);
    setDeposit(28000);
    setDistance(1.2);
    setNearestHub('Forum Mall & Jyoti Nivas College');
    setAmenities(['High-Speed WiFi', 'Power Backup', 'Daily Housekeeping', 'Attached Washroom']);
    setMetroConnectivity(true);
    setNearestMetroStation('South End Metro');
    setDistanceToMetroKm(1.8);
    setBusStopProximity('100m from 80ft Road');
    setCommunityScore(87);
    setVerificationStatus('Academic Dataset');
    setAreaSqFt(180);
    setOccupancyOrType('Single Private Room');
    setFurnishing('Fully Furnished');
    setDescription('Clean, well-maintained space with high speed fiber internet, power backup and security.');
    setImageUrl('/images/bengaluru_student_pg_1794064061182.jpg');
    setIsModalOpen(true);
  };

  // Open modal for Edit
  const handleOpenEdit = (prop: Property) => {
    setEditingProperty(prop);
    setName(prop.name);
    setCategory(prop.category);
    setLocality(prop.locality);
    setLocation(prop.location);
    setRent(prop.rent);
    setDeposit(prop.deposit);
    setDistance(prop.distance);
    setNearestHub(prop.nearestHub);
    setAmenities(prop.amenities);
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
    setIsModalOpen(true);
  };

  const handleToggleAmenity = (a: string) => {
    setAmenities(prev => (prev.includes(a) ? prev.filter(item => item !== a) : [...prev, a]));
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    if (editingProperty) {
      // Update
      const updated: Property = {
        ...editingProperty,
        name,
        category,
        locality,
        location,
        rent: Number(rent),
        deposit: Number(deposit),
        distance: Number(distance),
        nearestHub,
        amenities,
        transport: {
          ...editingProperty.transport,
          metroConnectivity,
          nearestMetroStation,
          distanceToMetroKm: Number(distanceToMetroKm),
          busStopProximity
        },
        communityScore: Number(communityScore),
        communityBreakdown: {
          safetyAndLighting: Math.min(100, Math.round(Number(communityScore) * 1.02)),
          walkabilityAndTransit: Math.min(100, Math.round(Number(communityScore) * 0.98)),
          socialAndDining: Math.min(100, Math.round(Number(communityScore) * 1.01)),
          civicInfrastructure: Math.min(100, Math.round(Number(communityScore) * 0.96)),
          noiseAndCleanliness: Math.min(100, Math.round(Number(communityScore) * 0.99))
        },
        verificationStatus,
        specs: {
          areaSqFt: Number(areaSqFt),
          occupancyOrType,
          furnishing
        },
        description,
        imageUrl
      };
      updateProperty(updated);
      setStatusMessage(`Updated "${updated.name}" successfully.`);
    } else {
      // Create new
      const created = addProperty({
        name,
        category,
        locality,
        location,
        rent: Number(rent),
        deposit: Number(deposit),
        distance: Number(distance),
        nearestHub,
        amenities,
        transport: {
          metroConnectivity,
          nearestMetroStation: nearestMetroStation || 'Nearest Corridor Station',
          distanceToMetroKm: Number(distanceToMetroKm),
          busStopProximity,
          cabsAvailability: 'High'
        },
        communityScore: Number(communityScore),
        communityBreakdown: {
          safetyAndLighting: Math.min(100, Math.round(Number(communityScore) * 1.02)),
          walkabilityAndTransit: Math.min(100, Math.round(Number(communityScore) * 0.98)),
          socialAndDining: Math.min(100, Math.round(Number(communityScore) * 1.01)),
          civicInfrastructure: Math.min(100, Math.round(Number(communityScore) * 0.96)),
          noiseAndCleanliness: Math.min(100, Math.round(Number(communityScore) * 0.99))
        },
        verificationStatus,
        coordinates: [12.9716 + (Math.random() - 0.5) * 0.1, 77.5946 + (Math.random() - 0.5) * 0.1],
        imageUrl,
        description,
        specs: {
          areaSqFt: Number(areaSqFt),
          occupancyOrType,
          furnishing
        }
      });
      setStatusMessage(`Created "${created.name}" with ID ${created.id}.`);
    }

    setIsModalOpen(false);
    setTimeout(() => setStatusMessage(null), 3000);
  };

  const handleDelete = (id: string) => {
    deleteProperty(id);
    setConfirmDeleteId(null);
    setStatusMessage('Property removed successfully.');
    setTimeout(() => setStatusMessage(null), 3000);
  };

  const handleStatusChange = (id: string, status: VerificationStatus) => {
    updateVerificationStatus(id, status);
  };

  const handleResetData = () => {
    if (window.confirm('Reset dataset to initial 13 verified Bengaluru sample properties? Any custom additions will be reverted.')) {
      const reset = resetToDefaultData();
      onPropertiesChanged(reset);
      setStatusMessage('Dataset restored to default 13 Bengaluru entries.');
      setTimeout(() => setStatusMessage(null), 3000);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 pb-16">
      
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <SlidersHorizontal className="w-6 h-6 text-[#144234]" />
            <span>Dataset & Property CRUD Management</span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Add new Bengaluru listings, edit specifications, adjust community scores, and toggle verification audit flags
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={handleResetData}
            className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl transition-colors flex items-center gap-1.5 shadow-2xs"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Demo Data</span>
          </button>

          <button
            onClick={handleOpenCreate}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#144234] hover:bg-[#1B5441] rounded-xl transition-colors flex items-center gap-1.5 shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Add Property Listing</span>
          </button>
        </div>
      </div>

      {/* Status Feedback Toast */}
      {statusMessage && (
        <div className="p-3 bg-emerald-50 text-emerald-900 text-xs font-medium rounded-xl border border-emerald-200 flex items-center gap-2 animate-in fade-in duration-150">
          <Check className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Main Table of Properties */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
            Catalogued Property Records ({properties.length})
          </span>
          <span className="text-xs text-slate-400">
            Real-time persistence in browser LocalStorage
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-semibold uppercase text-[11px]">
                <th className="py-3 px-4">Property</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Locality</th>
                <th className="py-3 px-4">Monthly Rent</th>
                <th className="py-3 px-4">Hub Distance</th>
                <th className="py-3 px-4">Community</th>
                <th className="py-3 px-4">Verification Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {properties.map(p => (
                <tr key={p.id} className="hover:bg-slate-50/60 transition-colors">
                  <td className="py-3 px-4">
                    <div className="font-bold text-slate-900 flex items-center gap-1.5">
                      <span>{p.name}</span>
                      {p.isCustomAdded && (
                        <span className="text-[9px] bg-blue-100 text-blue-800 px-1.5 py-0.2 rounded font-semibold uppercase">
                          Custom
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono">ID: {p.id}</div>
                  </td>

                  <td className="py-3 px-4 text-slate-700 font-medium">
                    {p.category}
                  </td>

                  <td className="py-3 px-4 text-slate-600">
                    {p.locality}
                  </td>

                  <td className="py-3 px-4 font-mono font-bold text-[#144234]">
                    ₹{p.rent.toLocaleString('en-IN')}
                  </td>

                  <td className="py-3 px-4 text-slate-600">
                    <span className="font-mono">{p.distance} km</span>
                    <span className="text-[10px] text-slate-400 block truncate max-w-[140px]">{p.nearestHub}</span>
                  </td>

                  <td className="py-3 px-4 font-mono font-bold text-slate-700">
                    {p.communityScore}/100
                  </td>

                  <td className="py-3 px-4">
                    <select
                      value={p.verificationStatus}
                      onChange={(e) => handleStatusChange(p.id, e.target.value as VerificationStatus)}
                      className="text-[11px] p-1 rounded bg-slate-50 border border-slate-300 font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#144234]"
                    >
                      <option value="Demo Verified">Demo Verified</option>
                      <option value="Academic Dataset">Academic Dataset</option>
                      <option value="Pending Audit">Pending Audit</option>
                    </select>
                  </td>

                  <td className="py-3 px-4 text-right space-x-1">
                    <button
                      type="button"
                      onClick={() => handleOpenEdit(p)}
                      className="p-1.5 text-slate-600 hover:text-[#144234] hover:bg-slate-100 rounded transition-colors"
                      title="Edit property"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(p.id)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors"
                      title="Delete property"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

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

              {/* Rent & Deposit */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700">Monthly Rent (₹) *</label>
                  <input
                    type="number"
                    required
                    min={1000}
                    value={rent}
                    onChange={(e) => setRent(Number(e.target.value))}
                    className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                  />
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-slate-700">Security Deposit (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={deposit}
                    onChange={(e) => setDeposit(Number(e.target.value))}
                    className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                  />
                </div>
              </div>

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
                  <select
                    value={verificationStatus}
                    onChange={(e) => setVerificationStatus(e.target.value as VerificationStatus)}
                    className="w-full p-2 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="Demo Verified">Demo Verified</option>
                    <option value="Academic Dataset">Academic Dataset</option>
                    <option value="Pending Audit">Pending Audit</option>
                  </select>
                </div>
              </div>

              {/* Amenities Selector */}
              <div className="space-y-1.5">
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
                  className="px-5 py-2 bg-[#144234] hover:bg-[#1B5441] text-white font-semibold rounded-lg shadow-xs flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{editingProperty ? 'Update Property' : 'Save New Listing'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};
