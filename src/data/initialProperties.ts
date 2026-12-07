import type { Property } from '../types/property.ts';

const PENDING_SAMPLE_IDS = new Set(['PROP-BLR-004', 'PROP-BLR-009']);

const RAW_SAMPLE_PROPERTIES: Property[] = [
  // 1. Student PG - Koramangala
  {
    id: 'PROP-BLR-001',
    name: 'Stanza Habitat Premium Student PG',
    category: 'Student PG',
    location: '4th Block, Koramangala, Bengaluru',
    locality: 'Koramangala',
    rent: 14500,
    deposit: 29000,
    distance: 1.1,
    nearestHub: 'Christ University Main Campus & Sony World',
    amenities: [
      'High-Speed WiFi',
      'Food / 3 Meals Included',
      'Power Backup',
      '24/7 Security & CCTV',
      'Daily Housekeeping',
      'Attached Washroom',
      'Study Desk & Chair',
      'Biometric Entry',
      'Laundry Service'
    ],
    transport: {
      metroConnectivity: true,
      nearestMetroStation: 'South End Circle / Dairy Circle (Proposed)',
      distanceToMetroKm: 2.3,
      busStopProximity: '90m from 80ft Road Bus Stop',
      cabsAvailability: 'High'
    },
    communityScore: 89,
    communityBreakdown: {
      safetyAndLighting: 92,
      walkabilityAndTransit: 90,
      socialAndDining: 95,
      civicInfrastructure: 82,
      noiseAndCleanliness: 84
    },
    verificationStatus: 'Demo Verified',
    coordinates: [12.9345, 77.6251],
    imageUrl: '/images/bengaluru_student_pg_1794064061182.jpg',
    description: 'Fully serviced modern student accommodation located in the heart of Koramangala 4th block. Features hygienic North & South Indian meals, biometric access control, and dedicated quiet study corners.',
    specs: {
      areaSqFt: 180,
      occupancyOrType: 'Twin Sharing / Private Room',
      furnishing: 'Fully Furnished'
    },
    createdAt: '2026-01-10T10:00:00Z'
  },

  // 2. Student PG - HSR Layout
  {
    id: 'PROP-BLR-002',
    name: 'GreenNest Scholars Co-Living PG',
    category: 'Student PG',
    location: 'Sector 2, HSR Layout, Bengaluru',
    locality: 'HSR Layout',
    rent: 12800,
    deposit: 25600,
    distance: 1.7,
    nearestHub: 'NIFT Bengaluru & 27th Main Commercial High Street',
    amenities: [
      'High-Speed WiFi',
      'Food / 3 Meals Included',
      'Power Backup',
      'Air Conditioning',
      '24/7 Security & CCTV',
      'Daily Housekeeping',
      'Attached Washroom',
      'Study Lounge',
      'RO Drinking Water'
    ],
    transport: {
      metroConnectivity: true,
      nearestMetroStation: 'Silk Board Metro Station (Yellow Line)',
      distanceToMetroKm: 1.6,
      busStopProximity: '140m from HSR Club Stop',
      cabsAvailability: 'High'
    },
    communityScore: 86,
    communityBreakdown: {
      safetyAndLighting: 88,
      walkabilityAndTransit: 87,
      socialAndDining: 89,
      civicInfrastructure: 84,
      noiseAndCleanliness: 82
    },
    verificationStatus: 'Academic Dataset',
    coordinates: [12.9128, 77.6450],
    imageUrl: '/images/bengaluru_student_pg_1794064061182.jpg',
    description: 'Peaceful student living environment with spacious tree-lined avenues. High speed internet with backup line, hygienic mess, and curated weekend student networking events.',
    specs: {
      areaSqFt: 165,
      occupancyOrType: 'Double Sharing AC Room',
      furnishing: 'Fully Furnished'
    },
    createdAt: '2026-01-12T11:00:00Z'
  },

  // 3. Student PG - Malleshwaram
  {
    id: 'PROP-BLR-003',
    name: 'Vidyarthi Heritage PG Residence',
    category: 'Student PG',
    location: '8th Cross, Margosa Road, Malleshwaram, Bengaluru',
    locality: 'Malleshwaram',
    rent: 9500,
    deposit: 19000,
    distance: 0.9,
    nearestHub: 'Indian Institute of Science (IISc) & MES College',
    amenities: [
      'High-Speed WiFi',
      'Food / 3 Meals Included',
      'Power Backup',
      '24/7 Security & CCTV',
      'Daily Housekeeping',
      'Library Reading Room',
      'Hot Water Geyser',
      'Purified Water'
    ],
    transport: {
      metroConnectivity: true,
      nearestMetroStation: 'Sampige Road Metro Station (Green Line)',
      distanceToMetroKm: 0.7,
      busStopProximity: '80m from 8th Cross Margosa Rd',
      cabsAvailability: 'High'
    },
    communityScore: 91,
    communityBreakdown: {
      safetyAndLighting: 94,
      walkabilityAndTransit: 93,
      socialAndDining: 90,
      civicInfrastructure: 89,
      noiseAndCleanliness: 88
    },
    verificationStatus: 'Demo Verified',
    coordinates: [13.0035, 77.5652],
    imageUrl: '/images/bengaluru_student_pg_1794064061182.jpg',
    description: 'Traditional, safe, and academically focused residence ideal for IISc researchers and degree students. Walking distance to Sampige Road Green Line Metro and iconic cafes.',
    specs: {
      areaSqFt: 140,
      occupancyOrType: 'Triple / Twin Sharing',
      furnishing: 'Fully Furnished'
    },
    createdAt: '2026-01-14T09:30:00Z'
  },

  // 4. Student PG - Electronic City
  {
    id: 'PROP-BLR-004',
    name: 'Silicon Grove Tech-Student PG',
    category: 'Student PG',
    location: 'Neeladri Road, Phase 1, Electronic City, Bengaluru',
    locality: 'Electronic City',
    rent: 8500,
    deposit: 15000,
    distance: 1.2,
    nearestHub: 'PES University Electronic City & Infosys Gate 1',
    amenities: [
      'High-Speed WiFi',
      'Food / 3 Meals Included',
      'Power Backup',
      '24/7 Security & CCTV',
      'Attached Washroom',
      'Gym Access',
      'Two-Wheeler Parking',
      'Self-Service Laundry'
    ],
    transport: {
      metroConnectivity: true,
      nearestMetroStation: 'Electronic City Metro (Yellow Line)',
      distanceToMetroKm: 0.9,
      busStopProximity: '110m from Neeladri Junction',
      cabsAvailability: 'Moderate'
    },
    communityScore: 82,
    communityBreakdown: {
      safetyAndLighting: 84,
      walkabilityAndTransit: 80,
      socialAndDining: 81,
      civicInfrastructure: 80,
      noiseAndCleanliness: 83
    },
    verificationStatus: 'Pending Audit',
    coordinates: [12.8420, 77.6745],
    imageUrl: '/images/bengaluru_student_pg_1794064061182.jpg',
    description: 'Affordable modern PG catered to engineering students and tech interns. High-speed dual fiber connections, gym facility, and quick access to major IT campuses.',
    specs: {
      areaSqFt: 150,
      occupancyOrType: 'Double Sharing Non-AC',
      furnishing: 'Fully Furnished'
    },
    createdAt: '2026-01-16T14:00:00Z'
  },

  // 5. Residential - Rajajinagar
  {
    id: 'PROP-BLR-005',
    name: 'Brigade Gateway Elegance 2BHK',
    category: 'Residential',
    location: 'Dr. Rajkumar Road, Rajajinagar, Bengaluru',
    locality: 'Rajajinagar',
    rent: 42000,
    deposit: 200000,
    distance: 0.4,
    nearestHub: 'World Trade Center & Orion Mall',
    amenities: [
      'High-Speed WiFi',
      'Power Backup',
      'Air Conditioning',
      '24/7 Security & CCTV',
      'Elevator',
      'Covered Parking',
      'Gym Access',
      'Swimming Pool',
      'Club House & Park'
    ],
    transport: {
      metroConnectivity: true,
      nearestMetroStation: 'Sandal Soap Factory Metro (Green Line)',
      distanceToMetroKm: 0.3,
      busStopProximity: '150m from Brigade Gateway Gate',
      cabsAvailability: 'High'
    },
    communityScore: 94,
    communityBreakdown: {
      safetyAndLighting: 96,
      walkabilityAndTransit: 95,
      socialAndDining: 93,
      civicInfrastructure: 94,
      noiseAndCleanliness: 91
    },
    verificationStatus: 'Demo Verified',
    coordinates: [12.9995, 77.5542],
    imageUrl: '/images/bengaluru_residential_apt_1794064061625.jpg',
    description: 'Premium 2BHK gated community apartment adjacent to WTC and Sandal Soap Factory Green Line Metro. Direct skywalk access to shopping, multiplex, and Columbia Asia Hospital.',
    specs: {
      areaSqFt: 1280,
      occupancyOrType: '2 BHK Luxury Apartment',
      furnishing: 'Semi-Furnished'
    },
    createdAt: '2026-01-18T10:15:00Z'
  },

  // 6. Residential - Indiranagar
  {
    id: 'PROP-BLR-006',
    name: 'Indiranagar Green Terrace 3BHK',
    category: 'Residential',
    location: '12th Main Road, HAL 2nd Stage, Indiranagar, Bengaluru',
    locality: 'Indiranagar',
    rent: 58000,
    deposit: 250000,
    distance: 0.6,
    nearestHub: '100ft Road Commercial Corridor & Toit',
    amenities: [
      'High-Speed WiFi',
      'Power Backup',
      'Air Conditioning',
      '24/7 Security & CCTV',
      'Covered Parking',
      'Elevator',
      'Modular Kitchen',
      'Private Terrace Balcony'
    ],
    transport: {
      metroConnectivity: true,
      nearestMetroStation: 'Indiranagar Metro (Purple Line)',
      distanceToMetroKm: 0.8,
      busStopProximity: '220m from CMH Road Bus Station',
      cabsAvailability: 'High'
    },
    communityScore: 92,
    communityBreakdown: {
      safetyAndLighting: 93,
      walkabilityAndTransit: 94,
      socialAndDining: 98,
      civicInfrastructure: 88,
      noiseAndCleanliness: 86
    },
    verificationStatus: 'Demo Verified',
    coordinates: [12.9772, 77.6415],
    imageUrl: '/images/bengaluru_residential_apt_1794064061625.jpg',
    description: 'Spacious boutique 3BHK home with wooden flooring, imported sanitaryware, and a large plant-filled balcony. Steps away from premier schools, dining, and Indiranagar Purple Line.',
    specs: {
      areaSqFt: 1850,
      occupancyOrType: '3 BHK Independent Floor',
      furnishing: 'Fully Furnished'
    },
    createdAt: '2026-01-20T12:00:00Z'
  },

  // 7. Residential - Whitefield
  {
    id: 'PROP-BLR-007',
    name: 'Prestige Shantiniketan Serene 2BHK',
    category: 'Residential',
    location: 'ITPL Main Road, Whitefield, Bengaluru',
    locality: 'Whitefield',
    rent: 36000,
    deposit: 150000,
    distance: 0.8,
    nearestHub: 'ITPL Tech Park & Nexus Shantiniketan Mall',
    amenities: [
      'Power Backup',
      '24/7 Security & CCTV',
      'Elevator',
      'Covered Parking',
      'Gym Access',
      'Swimming Pool',
      'Tennis & Badminton Courts',
      'Piped Gas'
    ],
    transport: {
      metroConnectivity: true,
      nearestMetroStation: 'Pattandur Agrahara / ITPL Metro (Purple Line)',
      distanceToMetroKm: 0.6,
      busStopProximity: '180m from ITPL Main Gate',
      cabsAvailability: 'High'
    },
    communityScore: 88,
    communityBreakdown: {
      safetyAndLighting: 90,
      walkabilityAndTransit: 88,
      socialAndDining: 87,
      civicInfrastructure: 86,
      noiseAndCleanliness: 89
    },
    verificationStatus: 'Academic Dataset',
    coordinates: [12.9710, 77.7512],
    imageUrl: '/images/bengaluru_residential_apt_1794064061625.jpg',
    description: 'Modern 2BHK in Bengaluru’s flagship integrated township. Zero-commute lifestyle for ITPL professionals, offering extensive manicured gardens and Olympic-size amenities.',
    specs: {
      areaSqFt: 1350,
      occupancyOrType: '2 BHK Township Apartment',
      furnishing: 'Semi-Furnished'
    },
    createdAt: '2026-01-22T08:45:00Z'
  },

  // 8. Residential - Jayanagar
  {
    id: 'PROP-BLR-008',
    name: 'Jayanagar Heritage Villa Portion 3BHK',
    category: 'Residential',
    location: '4th Block, near Jayanagar Complex, Bengaluru',
    locality: 'Jayanagar',
    rent: 48000,
    deposit: 220000,
    distance: 0.5,
    nearestHub: 'Jayanagar BDA Shopping Complex & Ashoka Pillar',
    amenities: [
      'Power Backup',
      'Covered Parking',
      'Solar Water Heating',
      'Private Garden Porch',
      'Rainwater Harvesting',
      '24/7 Security & CCTV'
    ],
    transport: {
      metroConnectivity: true,
      nearestMetroStation: 'Jayanagar Metro Station (Green Line)',
      distanceToMetroKm: 0.5,
      busStopProximity: '95m from 4th Block Bus Stand',
      cabsAvailability: 'High'
    },
    communityScore: 95,
    communityBreakdown: {
      safetyAndLighting: 96,
      walkabilityAndTransit: 97,
      socialAndDining: 94,
      civicInfrastructure: 95,
      noiseAndCleanliness: 93
    },
    verificationStatus: 'Demo Verified',
    coordinates: [12.9312, 77.5845],
    imageUrl: '/images/bengaluru_residential_apt_1794064061625.jpg',
    description: 'Charming ground-floor residential villa home situated in Jayanagar’s quiet residential block. Flanked by lush tree canopies, wide pavements, and top medical clinics.',
    specs: {
      areaSqFt: 1600,
      occupancyOrType: '3 BHK Ground Floor Villa',
      furnishing: 'Semi-Furnished'
    },
    createdAt: '2026-01-24T15:20:00Z'
  },

  // 9. Residential - Bellandur
  {
    id: 'PROP-BLR-009',
    name: 'Adarsh Palm Executive 3BHK',
    category: 'Residential',
    location: 'Marathahalli-Sarjapur Outer Ring Road, Bellandur, Bengaluru',
    locality: 'Bellandur',
    rent: 65000,
    deposit: 300000,
    distance: 1.2,
    nearestHub: 'Rmz Ecospace & Prestige Tech Park',
    amenities: [
      'High-Speed WiFi',
      'Power Backup',
      'Air Conditioning',
      '24/7 Security & CCTV',
      'Elevator',
      'Covered Parking',
      'Gym Access',
      'Swimming Pool',
      'Club House & Park'
    ],
    transport: {
      metroConnectivity: true,
      nearestMetroStation: 'Bellandur Metro (Blue Line - Under Finishing)',
      distanceToMetroKm: 1.1,
      busStopProximity: '250m from Ecospace Bus Terminal',
      cabsAvailability: 'High'
    },
    communityScore: 84,
    communityBreakdown: {
      safetyAndLighting: 87,
      walkabilityAndTransit: 81,
      socialAndDining: 88,
      civicInfrastructure: 79,
      noiseAndCleanliness: 82
    },
    verificationStatus: 'Pending Audit',
    coordinates: [12.9268, 77.6770],
    imageUrl: '/images/bengaluru_residential_apt_1794064061625.jpg',
    description: 'Executive family apartment positioned along the ORR technology corridor. Walking distance to RMZ Ecospace and Bellandur tech hubs, featuring state-of-the-art security.',
    specs: {
      areaSqFt: 2100,
      occupancyOrType: '3 BHK High-Rise Residence',
      furnishing: 'Fully Furnished'
    },
    createdAt: '2026-01-25T11:40:00Z'
  },

  // 10. Commercial - Koramangala
  {
    id: 'PROP-BLR-010',
    name: 'WeCraft Plug & Play Coworking Suite',
    category: 'Commercial',
    location: '80ft Road, 6th Block, Koramangala, Bengaluru',
    locality: 'Koramangala',
    rent: 95000,
    deposit: 380000,
    distance: 0.5,
    nearestHub: 'Sony World Junction & Startup Hub Koramangala',
    amenities: [
      'High-Speed WiFi',
      'Power Backup',
      'Air Conditioning',
      '24/7 Security & CCTV',
      'Elevator',
      'Conference Rooms',
      'Coworking Lounge',
      'Cafeteria & Pantry',
      'Biometric Entry'
    ],
    transport: {
      metroConnectivity: true,
      nearestMetroStation: 'Tavarekere / Dairy Circle Metro',
      distanceToMetroKm: 2.1,
      busStopProximity: '60m from 6th Block Bus Stop',
      cabsAvailability: 'High'
    },
    communityScore: 93,
    communityBreakdown: {
      safetyAndLighting: 94,
      walkabilityAndTransit: 92,
      socialAndDining: 97,
      civicInfrastructure: 91,
      noiseAndCleanliness: 90
    },
    verificationStatus: 'Demo Verified',
    coordinates: [12.9360, 77.6230],
    imageUrl: '/images/bengaluru_commercial_office_1794064061447.jpg',
    description: 'Turnkey 35-seat plug-and-play startup office with enterprise-grade redundant fiber lines, glass-door meeting suites, coffee bar, and 24/7 access badge control.',
    specs: {
      areaSqFt: 2200,
      occupancyOrType: '35 Workstations + 2 Cabins',
      furnishing: 'Plug & Play Commercial'
    },
    createdAt: '2026-01-26T16:00:00Z'
  },

  // 11. Commercial - Bellandur Outer Ring Road
  {
    id: 'PROP-BLR-011',
    name: 'Embassy TechSquare Enterprise Wing',
    category: 'Commercial',
    location: 'Kadubeesanahalli, Outer Ring Road, Bengaluru',
    locality: 'Bellandur',
    rent: 180000,
    deposit: 720000,
    distance: 0.6,
    nearestHub: 'Cisco Campus & Prestige Cessna Business Park',
    amenities: [
      'High-Speed WiFi',
      'Power Backup',
      'Air Conditioning',
      '24/7 Security & CCTV',
      'Elevator',
      'Covered Parking',
      'Conference Rooms',
      'Cafeteria & Pantry',
      'Server Room Infrastructure',
      'LEED Gold Certified'
    ],
    transport: {
      metroConnectivity: true,
      nearestMetroStation: 'Kadubeesanahalli Metro (Blue Line)',
      distanceToMetroKm: 0.4,
      busStopProximity: '100m from ORR Service Road Stop',
      cabsAvailability: 'High'
    },
    communityScore: 90,
    communityBreakdown: {
      safetyAndLighting: 93,
      walkabilityAndTransit: 88,
      socialAndDining: 90,
      civicInfrastructure: 89,
      noiseAndCleanliness: 88
    },
    verificationStatus: 'Demo Verified',
    coordinates: [12.9332, 77.6910],
    imageUrl: '/images/bengaluru_commercial_office_1794064061447.jpg',
    description: 'Grade-A enterprise commercial office wing tailored for scaling tech companies. Features 65 ergonomic workstations, executive boardroom with video conference gear, and dedicated basement parking.',
    specs: {
      areaSqFt: 4500,
      occupancyOrType: '65 Workstations + Boardroom',
      furnishing: 'Plug & Play Commercial'
    },
    createdAt: '2026-01-28T13:20:00Z'
  },

  // 12. Commercial - Whitefield
  {
    id: 'PROP-BLR-012',
    name: 'Brigade IRV Centre Commercial Suite',
    category: 'Commercial',
    location: 'Nallurahalli Main Road, Whitefield, Bengaluru',
    locality: 'Whitefield',
    rent: 120000,
    deposit: 480000,
    distance: 1.0,
    nearestHub: 'Sigma Tech Park & Forum South Bangalore',
    amenities: [
      'High-Speed WiFi',
      'Power Backup',
      'Air Conditioning',
      '24/7 Security & CCTV',
      'Elevator',
      'Covered Parking',
      'Conference Rooms',
      'Coworking Lounge',
      'Biometric Entry'
    ],
    transport: {
      metroConnectivity: true,
      nearestMetroStation: 'Kundalahalli Metro Station (Purple Line)',
      distanceToMetroKm: 1.2,
      busStopProximity: '120m from Nallurahalli Junction',
      cabsAvailability: 'High'
    },
    communityScore: 87,
    communityBreakdown: {
      safetyAndLighting: 89,
      walkabilityAndTransit: 84,
      socialAndDining: 86,
      civicInfrastructure: 87,
      noiseAndCleanliness: 88
    },
    verificationStatus: 'Academic Dataset',
    coordinates: [12.9645, 77.7280],
    imageUrl: '/images/bengaluru_commercial_office_1794064061447.jpg',
    description: 'Modern glass-facade commercial office floor in Whitefield. Double height entrance lobby, dedicated visitor parking, VRV energy-efficient air conditioning, and high-speed passenger elevators.',
    specs: {
      areaSqFt: 3100,
      occupancyOrType: '45 Workstations + 3 Cabins',
      furnishing: 'Plug & Play Commercial'
    },
    createdAt: '2026-01-30T10:00:00Z'
  },

  // 13. Commercial - Hebbal / Manyata
  {
    id: 'PROP-BLR-013',
    name: 'Manyata Business Vista Executive Hub',
    category: 'Commercial',
    location: 'Near Gate 1, Manyata Embassy Business Park, Hebbal, Bengaluru',
    locality: 'Hebbal',
    rent: 145000,
    deposit: 580000,
    distance: 0.5,
    nearestHub: 'Manyata Tech Park & Hebbal Flyover Corridor',
    amenities: [
      'High-Speed WiFi',
      'Power Backup',
      'Air Conditioning',
      '24/7 Security & CCTV',
      'Elevator',
      'Covered Parking',
      'Conference Rooms',
      'Server Room Infrastructure',
      'Cafeteria & Pantry'
    ],
    transport: {
      metroConnectivity: true,
      nearestMetroStation: 'Nagawara Metro Station (Pink & Blue Line)',
      distanceToMetroKm: 1.4,
      busStopProximity: '80m from Manyata Gate 1 Bus Stand',
      cabsAvailability: 'High'
    },
    communityScore: 89,
    communityBreakdown: {
      safetyAndLighting: 91,
      walkabilityAndTransit: 88,
      socialAndDining: 89,
      civicInfrastructure: 90,
      noiseAndCleanliness: 87
    },
    verificationStatus: 'Demo Verified',
    coordinates: [13.0365, 77.5985],
    imageUrl: '/images/bengaluru_commercial_office_1794064061447.jpg',
    description: 'Strategically located corporate office floor just opposite Manyata Embassy Business Park. Ideal for IT consulting firms and global capability centers looking for swift airport connectivity.',
    specs: {
      areaSqFt: 3800,
      occupancyOrType: '50 Workstations + 4 Cabins',
      furnishing: 'Plug & Play Commercial'
    },
    createdAt: '2026-02-01T11:15:00Z'
  }
];

export const INITIAL_PROPERTIES: Property[] = RAW_SAMPLE_PROPERTIES.map((prop) => {
  const isPendingSample = PENDING_SAMPLE_IDS.has(prop.id);
  const lastUpdatedAt = prop.updatedAt || prop.createdAt;
  return {
    ...prop,
    ownerId: null,
    approvalStatus: isPendingSample ? 'pending' : 'approved',
    isPublished: !isPendingSample,
    isPrivate: false,
    dataSourceType: 'sample',
    isSample: true,
    isCustomAdded: false,
    updatedAt: lastUpdatedAt,
    sourceDetails: {
      sourceCategory: 'sample_dataset',
      sourceName: 'CivicRealms Bengaluru Academic Sample Dataset',
      submitterType: 'system_sample',
      verificationNotes: isPendingSample
        ? 'Illustrative Bengaluru sample listing held in Pending Audit state for moderation review.'
        : 'Illustrative Bengaluru academic sample record (not a verified real-world listing).',
      lastUpdatedAt,
    },
  };
});

export const BENGALURU_LOCALITIES = [
  'All Localities',
  'Koramangala',
  'Indiranagar',
  'HSR Layout',
  'Whitefield',
  'Electronic City',
  'Malleshwaram',
  'Jayanagar',
  'Bellandur',
  'Rajajinagar',
  'Hebbal',
  'BTM Layout',
  'Marathahalli',
  'Sarjapur Road',
  'Peenya'
];

export const ALL_AVAILABLE_AMENITIES = [
  'High-Speed WiFi',
  'Power Backup',
  'Air Conditioning',
  '24/7 Security & CCTV',
  'Attached Washroom',
  'Food / 3 Meals Included',
  'Daily Housekeeping',
  'Elevator',
  'Covered Parking',
  'Gym Access',
  'Swimming Pool',
  'Conference Rooms',
  'Coworking Lounge',
  'Biometric Entry',
  'Cafeteria & Pantry',
  'Two-Wheeler Parking',
  'Library Reading Room'
];
