import { getDatabase } from '../db/index.js';
import { getEffectivePriority } from '../utils/priorityEngine.js';

export const getCollectorAssignments = (req, res, next) => {
  try {
    const db = getDatabase();
    const rows = db
      .prepare(
        `SELECT
           r.id,
           r.category,
           r.description,
           r.latitude,
           r.longitude,
           r.image_path,
           r.status,
           r.verification_status,
           r.priority_score,
           r.priority_level,
           r.priority_factors,
           r.priority_override_score,
           r.priority_override_level,
           r.priority_override_reason,
           r.assigned_at,
           r.created_at,
           r.updated_at,
           assigner.full_name AS assigned_by_name
         FROM waste_reports r
         LEFT JOIN users assigner ON assigner.id = r.assigned_by
         WHERE r.assigned_collector_id = ?
         ORDER BY r.assigned_at DESC, r.id DESC`
      )
      .all(req.user.id);

    const assignments = rows
      .map((row) => {
        const priority = getEffectivePriority(row);
        return {
          id: row.id,
          category: row.category,
          description: row.description,
          latitude: row.latitude,
          longitude: row.longitude,
          imagePath: row.image_path,
          status: row.status,
          verificationStatus: row.verification_status,
          priorityScore: priority.score,
          priorityLevel: priority.level,
          assignedAt: row.assigned_at,
          assignedByName: row.assigned_by_name || 'Admin',
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        };
      })
      .sort((a, b) => b.priorityScore - a.priorityScore || b.id - a.id);

    res.status(200).json({ assignments });
  } catch (error) {
    next(error);
  }
};
