import { closeDatabase, initializeDatabase } from './index.js';

const DEMO_FACILITIES = [
  {
    name: 'Central Park Recycling Hub (Demo)',
    type: 'recycling_center',
    address: '12 Connaught Place Outer Circle, New Delhi (Demo Address)',
    latitude: 28.6315,
    longitude: 77.2167,
    acceptedMaterials: ['Plastic Waste', 'Electronic Waste', 'Mixed Waste'],
    openingHours: 'Mon–Sat, 8:00 AM – 6:00 PM',
    status: 'operational',
    isDemo: 1,
  },
  {
    name: 'Green Valley Compost Point (Demo)',
    type: 'compost_hub',
    address: '45 Lodhi Garden East Gate, New Delhi (Demo Address)',
    latitude: 28.5931,
    longitude: 77.2219,
    acceptedMaterials: ['Organic Waste'],
    openingHours: 'Daily, 7:00 AM – 5:00 PM',
    status: 'operational',
    isDemo: 1,
  },
  {
    name: 'South Civic E-Waste & Hazardous Drop-off (Demo)',
    type: 'drop_off_point',
    address: '88 Saket District Centre, New Delhi (Demo Address)',
    latitude: 28.5245,
    longitude: 77.2066,
    acceptedMaterials: ['Electronic Waste', 'Hazardous Waste'],
    openingHours: 'Tue–Sun, 9:00 AM – 5:00 PM',
    status: 'operational',
    isDemo: 1,
  },
  {
    name: 'West Transfer & Construction Recovery Site (Demo)',
    type: 'transfer_station',
    address: '210 Rajouri Garden Link Rd, New Delhi (Demo Address)',
    latitude: 28.6419,
    longitude: 77.1219,
    acceptedMaterials: ['Construction Waste', 'Mixed Waste', 'Other'],
    openingHours: 'Mon–Fri, 9:00 AM – 4:00 PM',
    status: 'maintenance',
    isDemo: 1,
  },
];

const seedFacilities = () => {
  const db = initializeDatabase();

  const existingCount = db.prepare('SELECT COUNT(*) AS count FROM facilities').get().count;
  if (existingCount > 0) {
    console.log(`Facilities table already has ${existingCount} record(s); skipping demo seed.`);
    closeDatabase();
    return;
  }

  const insert = db.prepare(`
    INSERT INTO facilities (
      name, type, address, latitude, longitude,
      accepted_materials, opening_hours, status, is_demo
    ) VALUES (
      @name, @type, @address, @latitude, @longitude,
      @acceptedMaterials, @openingHours, @status, @isDemo
    )
  `);

  const run = db.transaction(() => {
    for (const site of DEMO_FACILITIES) {
      insert.run({
        ...site,
        acceptedMaterials: JSON.stringify(site.acceptedMaterials),
      });
      console.log(`Seeded demo drop-off site: ${site.name}`);
    }
  });

  run();
  closeDatabase();
};

seedFacilities();
