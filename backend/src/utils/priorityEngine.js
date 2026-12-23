/**
 * Configurable rule-based smart priority scoring engine (0–100).
 * Purely deterministic and explainable — no AI or automatic hazard detection.
 * Factors: waste category, time since submission, admin-confirmed severity,
 * nearby unresolved reports (cluster density), and sensitive location proximity.
 */
export const PRIORITY_CONFIG = Object.freeze({
  categoryScores: Object.freeze({
    'Hazardous Waste': 30,
    'Electronic Waste': 22,
    'Construction Waste': 18,
    'Plastic Waste': 14,
    'Mixed Waste': 14,
    'Organic Waste': 10,
    Other: 8,
  }),
  defaultCategoryScore: 8,
  ageRules: Object.freeze([
    { minHours: 168, points: 20, label: 'Open 7+ days' },
    { minHours: 72, points: 16, label: 'Open 3–7 days' },
    { minHours: 24, points: 12, label: 'Open 1–3 days' },
    { minHours: 6, points: 8, label: 'Open 6–24 hours' },
    { minHours: 0, points: 4, label: 'Submitted within 6 hours' },
  ]),
  severityScores: Object.freeze({
    unassessed: { points: 0, label: 'Not yet assessed by admin' },
    low: { points: 5, label: 'Low severity confirmed' },
    moderate: { points: 12, label: 'Moderate severity confirmed' },
    high: { points: 20, label: 'High severity confirmed' },
    severe: { points: 25, label: 'Severe hazard confirmed' },
  }),
  nearbyRadiusKm: 1.0,
  nearbyRules: Object.freeze([
    { minCount: 5, points: 15, label: '5+ nearby unresolved reports' },
    { minCount: 3, points: 10, label: '3–4 nearby unresolved reports' },
    { minCount: 1, points: 5, label: '1–2 nearby unresolved reports' },
    { minCount: 0, points: 0, label: 'No nearby unresolved reports' },
  ]),
  sensitiveLocationPoints: 10,
  thresholds: Object.freeze({
    lowMax: 29,
    mediumMax: 59,
    highMax: 79,
  }),
});

export const SEVERITY_LEVELS = ['unassessed', 'low', 'moderate', 'high', 'severe'];
export const PRIORITY_LEVELS = ['low', 'medium', 'high', 'critical'];
export const UNRESOLVED_STATUSES = new Set(['submitted', 'under_review', 'assigned', 'collected']);

export const haversineKm = (lat1, lon1, lat2, lon2) => {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371; // Earth radius in km
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

export const countNearbyUnresolved = (targetReport, allReports, radiusKm = PRIORITY_CONFIG.nearbyRadiusKm) => {
  const lat = Number(targetReport.latitude);
  const lng = Number(targetReport.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Array.isArray(allReports)) {
    return 0;
  }

  let count = 0;
  for (const other of allReports) {
    if (!other || other.id === targetReport.id) continue;
    if (!UNRESOLVED_STATUSES.has(other.status)) continue;
    const oLat = Number(other.latitude);
    const oLng = Number(other.longitude);
    if (!Number.isFinite(oLat) || !Number.isFinite(oLng)) continue;
    if (haversineKm(lat, lng, oLat, oLng) <= radiusKm) {
      count += 1;
    }
  }
  return count;
};

export const getPriorityLevelForScore = (score) => {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  if (clamped <= PRIORITY_CONFIG.thresholds.lowMax) return 'low';
  if (clamped <= PRIORITY_CONFIG.thresholds.mediumMax) return 'medium';
  if (clamped <= PRIORITY_CONFIG.thresholds.highMax) return 'high';
  return 'critical';
};

export const getDefaultScoreForLevel = (level) => {
  switch (level) {
    case 'critical':
      return 90;
    case 'high':
      return 70;
    case 'medium':
      return 45;
    case 'low':
    default:
      return 15;
  }
};

export const calculatePriority = ({
  category,
  createdAt,
  severityLevel = 'unassessed',
  nearSensitiveLocation = false,
  nearbyUnresolvedCount = 0,
  now = new Date(),
}) => {
  const factors = [];

  // 1. Waste category factor
  const categoryPoints =
    PRIORITY_CONFIG.categoryScores[category] ?? PRIORITY_CONFIG.defaultCategoryScore;
  factors.push({
    key: 'category',
    label: 'Waste category',
    points: categoryPoints,
    detail: category || 'Other',
  });

  // 2. Time since submission factor
  const submittedMs = createdAt ? new Date(createdAt).getTime() : now.getTime();
  const hoursOpen = Number.isFinite(submittedMs)
    ? Math.max(0, (now.getTime() - submittedMs) / (1000 * 60 * 60))
    : 0;
  const ageRule =
    PRIORITY_CONFIG.ageRules.find((rule) => hoursOpen >= rule.minHours) ||
    PRIORITY_CONFIG.ageRules[PRIORITY_CONFIG.ageRules.length - 1];
  factors.push({
    key: 'age',
    label: 'Time since submission',
    points: ageRule.points,
    detail: `${ageRule.label} (${hoursOpen.toFixed(hoursOpen < 10 ? 1 : 0)}h)`,
  });

  // 3. Admin-confirmed severity factor
  const normalizedSeverity = PRIORITY_CONFIG.severityScores[severityLevel]
    ? severityLevel
    : 'unassessed';
  const severityRule = PRIORITY_CONFIG.severityScores[normalizedSeverity];
  factors.push({
    key: 'severity',
    label: 'Admin-confirmed severity',
    points: severityRule.points,
    detail: severityRule.label,
  });

  // 4. Nearby unresolved reports (spatial density)
  const nearby = Math.max(0, Math.floor(Number(nearbyUnresolvedCount) || 0));
  const nearbyRule =
    PRIORITY_CONFIG.nearbyRules.find((rule) => nearby >= rule.minCount) ||
    PRIORITY_CONFIG.nearbyRules[PRIORITY_CONFIG.nearbyRules.length - 1];
  factors.push({
    key: 'nearby_reports',
    label: `Nearby unresolved reports (${PRIORITY_CONFIG.nearbyRadiusKm} km)`,
    points: nearbyRule.points,
    detail: nearby === 0 ? nearbyRule.label : `${nearby} unresolved report(s) within ${PRIORITY_CONFIG.nearbyRadiusKm} km`,
  });

  // 5. Admin-confirmed proximity to sensitive location
  const isSensitive = Boolean(nearSensitiveLocation);
  factors.push({
    key: 'sensitive_location',
    label: 'Near sensitive location',
    points: isSensitive ? PRIORITY_CONFIG.sensitiveLocationPoints : 0,
    detail: isSensitive
      ? 'Admin confirmed near school, hospital, market, or water body'
      : 'Not flagged as near a sensitive location',
  });

  const rawScore = factors.reduce((sum, factor) => sum + factor.points, 0);
  const score = Math.max(0, Math.min(100, Math.round(rawScore)));
  const level = getPriorityLevelForScore(score);

  return {
    score,
    level,
    factors,
  };
};

export const getEffectivePriority = (row) => {
  const hasOverride =
    row.priority_override_level !== null &&
    row.priority_override_level !== undefined &&
    row.priority_override_level !== '';

  let parsedFactors = [];
  if (typeof row.priority_factors === 'string' && row.priority_factors.trim()) {
    try {
      parsedFactors = JSON.parse(row.priority_factors);
    } catch {
      parsedFactors = [];
    }
  } else if (Array.isArray(row.priority_factors)) {
    parsedFactors = row.priority_factors;
  }

  const calculatedScore = Number.isFinite(Number(row.priority_score))
    ? Number(row.priority_score)
    : 0;
  const calculatedLevel = row.priority_level || getPriorityLevelForScore(calculatedScore);

  const effectiveLevel = hasOverride ? row.priority_override_level : calculatedLevel;
  const effectiveScore = hasOverride
    ? Number.isFinite(Number(row.priority_override_score))
      ? Number(row.priority_override_score)
      : getDefaultScoreForLevel(row.priority_override_level)
    : calculatedScore;

  return {
    score: effectiveScore,
    level: effectiveLevel,
    calculatedScore,
    calculatedLevel,
    factors: parsedFactors,
    isOverridden: hasOverride,
    overrideScore: row.priority_override_score ?? null,
    overrideLevel: row.priority_override_level ?? null,
    overrideReason: row.priority_override_reason ?? null,
    overrideBy: row.priority_override_by ?? null,
    overrideAt: row.priority_override_at ?? null,
  };
};
