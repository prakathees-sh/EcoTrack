/**
 * Configurable rule-based priority scoring engine (0–100).
 * Purely deterministic and explainable — no AI or automatic hazard detection.
 */
export const PRIORITY_CONFIG = Object.freeze({
  categoryScores: Object.freeze({
    'Hazardous Waste': 35,
    'Electronic Waste': 25,
    'Construction Waste': 20,
    'Plastic Waste': 15,
    'Mixed Waste': 15,
    'Organic Waste': 12,
    Other: 10,
  }),
  defaultCategoryScore: 10,
  ageRules: Object.freeze([
    { minHours: 168, points: 25, label: 'Open 7+ days' },
    { minHours: 72, points: 20, label: 'Open 3–7 days' },
    { minHours: 24, points: 15, label: 'Open 1–3 days' },
    { minHours: 6, points: 10, label: 'Open 6–24 hours' },
    { minHours: 0, points: 5, label: 'Submitted within 6 hours' },
  ]),
  severityScores: Object.freeze({
    unassessed: { points: 0, label: 'Not yet assessed by admin' },
    low: { points: 5, label: 'Low severity confirmed' },
    moderate: { points: 12, label: 'Moderate severity confirmed' },
    high: { points: 20, label: 'High severity confirmed' },
    severe: { points: 25, label: 'Severe hazard confirmed' },
  }),
  sensitiveLocationPoints: 15,
  thresholds: Object.freeze({
    lowMax: 29,
    mediumMax: 59,
    highMax: 79,
  }),
});

export const SEVERITY_LEVELS = ['unassessed', 'low', 'moderate', 'high', 'severe'];
export const PRIORITY_LEVELS = ['low', 'medium', 'high', 'critical'];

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

  // 4. Admin-confirmed proximity to sensitive location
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
