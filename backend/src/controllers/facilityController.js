import { getDatabase } from '../db/index.js';
import { AppError } from '../middleware/errorHandler.js';
import { ALLOWED_CATEGORIES } from './reportController.js';

const ALLOWED_TYPES = new Set([
  'recycling_center',
  'transfer_station',
  'compost_hub',
  'drop_off_point',
  'landfill',
]);

const ALLOWED_STATUSES = new Set(['operational', 'maintenance', 'closed']);

const parseCoordinate = (value, min, max) => {
  if (value === undefined || value === null || String(value).trim() === '') {
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) {
    return null;
  }
  return num;
};

const parseMaterials = (raw) => {
  if (Array.isArray(raw)) {
    return raw
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter((item) => ALLOWED_CATEGORIES.includes(item));
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((item) => typeof item === 'string' && item.trim());
      }
    } catch {
      return raw
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
    }
  }
  return [];
};

const mapFacility = (row) => ({
  id: row.id,
  name: row.name,
  type: row.type,
  address: row.address || '',
  latitude: row.latitude,
  longitude: row.longitude,
  acceptedMaterials: parseMaterials(row.accepted_materials),
  openingHours: row.opening_hours || '',
  status: row.status,
  isDemo: Boolean(row.is_demo),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const parseFacilityId = (raw) => {
  const id = Number.parseInt(raw, 10);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('Invalid facility ID.', 400, 'VALIDATION_ERROR');
  }
  return id;
};

const validateFacilityPayload = (body, { partial = false } = {}) => {
  const out = {};

  if (!partial || body.name !== undefined) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 3) {
      throw new AppError('Site name must be at least 3 characters.', 400, 'VALIDATION_ERROR');
    }
    out.name = name;
  }

  if (!partial || body.type !== undefined) {
    const type = typeof body.type === 'string' ? body.type.trim() : 'drop_off_point';
    if (!ALLOWED_TYPES.has(type)) {
      throw new AppError('Invalid site type.', 400, 'VALIDATION_ERROR');
    }
    out.type = type;
  }

  if (!partial || body.address !== undefined) {
    const address = typeof body.address === 'string' ? body.address.trim() : '';
    if (address.length < 5) {
      throw new AppError('Address must be at least 5 characters.', 400, 'VALIDATION_ERROR');
    }
    out.address = address;
  }

  if (!partial || body.latitude !== undefined) {
    const lat = parseCoordinate(body.latitude, -90, 90);
    if (lat === null) {
      throw new AppError('Latitude must be a valid number between -90 and 90.', 400, 'VALIDATION_ERROR');
    }
    out.latitude = lat;
  }

  if (!partial || body.longitude !== undefined) {
    const lng = parseCoordinate(body.longitude, -180, 180);
    if (lng === null) {
      throw new AppError('Longitude must be a valid number between -180 and 180.', 400, 'VALIDATION_ERROR');
    }
    out.longitude = lng;
  }

  if (!partial || body.acceptedMaterials !== undefined) {
    const materials = [...new Set(parseMaterials(body.acceptedMaterials))];
    if (materials.length === 0) {
      throw new AppError('Select at least one accepted waste material.', 400, 'VALIDATION_ERROR');
    }
    out.acceptedMaterials = materials;
  }

  if (!partial || body.openingHours !== undefined) {
    const hours = typeof body.openingHours === 'string' ? body.openingHours.trim() : '';
    if (!hours) {
      throw new AppError('Please provide opening hours.', 400, 'VALIDATION_ERROR');
    }
    out.openingHours = hours;
  }

  if (!partial || body.status !== undefined) {
    const status = typeof body.status === 'string' ? body.status.trim() : 'operational';
    if (!ALLOWED_STATUSES.has(status)) {
      throw new AppError('Invalid operational status.', 400, 'VALIDATION_ERROR');
    }
    out.status = status;
  }

  return out;
};

export const listPublicFacilities = (req, res, next) => {
  try {
    const db = getDatabase();
    const { search = '', material = '' } = req.query;

    const rows = db
      .prepare(
        `SELECT id, name, type, address, latitude, longitude,
                accepted_materials, opening_hours, status, is_demo,
                created_at, updated_at
         FROM facilities
         WHERE status != 'closed'
         ORDER BY CASE WHEN status = 'operational' THEN 0 ELSE 1 END, name ASC`
      )
      .all();

    let sites = rows.map(mapFacility);

    const queryText = String(search).trim().toLowerCase();
    if (queryText) {
      sites = sites.filter(
        (site) =>
          site.name.toLowerCase().includes(queryText) ||
          site.address.toLowerCase().includes(queryText) ||
          site.acceptedMaterials.some((m) => m.toLowerCase().includes(queryText))
      );
    }

    if (material && material !== 'all') {
      sites = sites.filter((site) => site.acceptedMaterials.includes(material));
    }

    res.status(200).json({ facilities: sites });
  } catch (error) {
    next(error);
  }
};

export const listAdminFacilities = (_req, res, next) => {
  try {
    const db = getDatabase();
    const rows = db
      .prepare(
        `SELECT id, name, type, address, latitude, longitude,
                accepted_materials, opening_hours, status, is_demo,
                created_at, updated_at
         FROM facilities
         ORDER BY id DESC`
      )
      .all();

    res.status(200).json({ facilities: rows.map(mapFacility) });
  } catch (error) {
    next(error);
  }
};

export const createFacility = (req, res, next) => {
  try {
    const data = validateFacilityPayload(req.body || {}, { partial: false });
    const db = getDatabase();
    const nowIso = new Date().toISOString();

    const result = db
      .prepare(
        `INSERT INTO facilities (
          name, type, address, latitude, longitude,
          accepted_materials, opening_hours, status, is_demo,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
      )
      .run(
        data.name,
        data.type,
        data.address,
        data.latitude,
        data.longitude,
        JSON.stringify(data.acceptedMaterials),
        data.openingHours,
        data.status,
        nowIso,
        nowIso
      );

    const created = db.prepare('SELECT * FROM facilities WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json({
      message: 'Drop-off site created.',
      facility: mapFacility(created),
    });
  } catch (error) {
    next(error);
  }
};

export const updateFacility = (req, res, next) => {
  try {
    const facilityId = parseFacilityId(req.params.id);
    const data = validateFacilityPayload(req.body || {}, { partial: true });
    const db = getDatabase();

    const existing = db.prepare('SELECT * FROM facilities WHERE id = ?').get(facilityId);
    if (!existing) {
      throw new AppError('Drop-off site not found.', 404, 'NOT_FOUND');
    }

    const nowIso = new Date().toISOString();
    const nextMaterials =
      data.acceptedMaterials !== undefined
        ? JSON.stringify(data.acceptedMaterials)
        : existing.accepted_materials;

    db.prepare(
      `UPDATE facilities
       SET name = ?,
           type = ?,
           address = ?,
           latitude = ?,
           longitude = ?,
           accepted_materials = ?,
           opening_hours = ?,
           status = ?,
           updated_at = ?
       WHERE id = ?`
    ).run(
      data.name ?? existing.name,
      data.type ?? existing.type,
      data.address ?? existing.address,
      data.latitude ?? existing.latitude,
      data.longitude ?? existing.longitude,
      nextMaterials,
      data.openingHours ?? existing.opening_hours,
      data.status ?? existing.status,
      nowIso,
      facilityId
    );

    const updated = db.prepare('SELECT * FROM facilities WHERE id = ?').get(facilityId);
    res.status(200).json({
      message: 'Drop-off site updated.',
      facility: mapFacility(updated),
    });
  } catch (error) {
    next(error);
  }
};

export const deactivateFacility = (req, res, next) => {
  try {
    const facilityId = parseFacilityId(req.params.id);
    const db = getDatabase();

    const existing = db.prepare('SELECT * FROM facilities WHERE id = ?').get(facilityId);
    if (!existing) {
      throw new AppError('Drop-off site not found.', 404, 'NOT_FOUND');
    }

    const nowIso = new Date().toISOString();
    db.prepare(
      `UPDATE facilities SET status = 'closed', updated_at = ? WHERE id = ?`
    ).run(nowIso, facilityId);

    const updated = db.prepare('SELECT * FROM facilities WHERE id = ?').get(facilityId);
    res.status(200).json({
      message: 'Drop-off site deactivated.',
      facility: mapFacility(updated),
    });
  } catch (error) {
    next(error);
  }
};
