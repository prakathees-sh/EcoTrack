import { closeDatabase, initializeDatabase } from './index.js';
import { hashPassword } from '../utils/auth.js';

const accountsToSeed = [
  {
    fullName: process.env.STAFF_ADMIN_NAME || 'EcoTrack Admin',
    email: (process.env.STAFF_ADMIN_EMAIL || 'admin@ecotrack.local').trim().toLowerCase(),
    password: process.env.STAFF_ADMIN_PASSWORD || 'AdminDemo123!',
    role: 'admin',
  },
  {
    fullName: process.env.STAFF_COLLECTOR_NAME || 'Jordan Rivera',
    email: (process.env.STAFF_COLLECTOR_EMAIL || 'collector@ecotrack.local').trim().toLowerCase(),
    password: process.env.STAFF_COLLECTOR_PASSWORD || 'CollectorDemo123!',
    role: 'collector',
  },
];

const seedStaff = () => {
  const db = initializeDatabase();

  const upsert = db.prepare(`
    INSERT INTO users (full_name, email, password_hash, role, status)
    VALUES (@fullName, @email, @passwordHash, @role, 'active')
    ON CONFLICT(email) DO UPDATE SET
      full_name = excluded.full_name,
      password_hash = excluded.password_hash,
      role = excluded.role,
      status = 'active',
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  `);

  const run = db.transaction(() => {
    for (const account of accountsToSeed) {
      upsert.run({
        fullName: account.fullName,
        email: account.email,
        passwordHash: hashPassword(account.password),
        role: account.role,
      });
      console.log(`Provisioned ${account.role} account: ${account.email}`);
    }
  });

  run();
  closeDatabase();
};

seedStaff();
