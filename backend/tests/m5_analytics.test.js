import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  computeCategoryDistribution,
  computeCollectorPerformance,
  computeHotspotClusters,
  computePriorityDistribution,
  computeReportingTrends,
  computeSummaryMetrics,
} from '../src/utils/analytics.js';
import {
  calculatePriority,
  countNearbyUnresolved,
  getPriorityLevelForScore,
  haversineKm,
} from '../src/utils/priorityEngine.js';

describe('Smart Priority Scoring Engine (M5)', () => {
  const fixedNow = new Date('2026-12-23T12:00:00Z');

  it('computes deterministic Low, Medium, High, Critical scores clamped to 0–100', () => {
    const low = calculatePriority({
      category: 'Other',
      createdAt: fixedNow.toISOString(),
      severityLevel: 'unassessed',
      nearSensitiveLocation: false,
      nearbyUnresolvedCount: 0,
      now: fixedNow,
    });
    assert.equal(low.score, 12); // 8 category + 4 age
    assert.equal(low.level, 'low');

    const critical = calculatePriority({
      category: 'Hazardous Waste',
      createdAt: new Date(fixedNow.getTime() - 200 * 3600 * 1000).toISOString(),
      severityLevel: 'severe',
      nearSensitiveLocation: true,
      nearbyUnresolvedCount: 6,
      now: fixedNow,
    });
    assert.equal(critical.score, 100); // 30 + 20 + 25 + 15 + 10
    assert.equal(critical.level, 'critical');
    assert.equal(critical.factors.length, 5);

    assert.equal(getPriorityLevelForScore(0), 'low');
    assert.equal(getPriorityLevelForScore(29), 'low');
    assert.equal(getPriorityLevelForScore(30), 'medium');
    assert.equal(getPriorityLevelForScore(59), 'medium');
    assert.equal(getPriorityLevelForScore(60), 'high');
    assert.equal(getPriorityLevelForScore(79), 'high');
    assert.equal(getPriorityLevelForScore(80), 'critical');
    assert.equal(getPriorityLevelForScore(150), 'critical');
  });

  it('counts nearby unresolved reports using Haversine distance', () => {
    const reports = [
      { id: 1, status: 'submitted', latitude: 28.6139, longitude: 77.209 },
      { id: 2, status: 'assigned', latitude: 28.615, longitude: 77.21 }, // ~0.16 km away
      { id: 3, status: 'resolved', latitude: 28.614, longitude: 77.2095 }, // resolved (ignored)
      { id: 4, status: 'submitted', latitude: 28.7041, longitude: 77.1025 }, // ~14 km away
    ];
    assert.ok(haversineKm(28.6139, 77.209, 28.615, 77.21) < 1.0);
    assert.equal(countNearbyUnresolved(reports[0], reports, 1.0), 1);
  });
});

describe('Analytics Pure Functions (M5)', () => {
  it('handles empty datasets safely without NaN or fabricated data', () => {
    const summary = computeSummaryMetrics([]);
    assert.equal(summary.totalReports, 0);
    assert.equal(summary.resolutionRate, 0);
    assert.equal(summary.avgResolutionTimeHours, null);

    assert.deepEqual(computeCategoryDistribution([]), []);
    assert.deepEqual(computeReportingTrends([], 'daily'), []);
    assert.deepEqual(computeReportingTrends([], 'weekly'), []);
    assert.deepEqual(computeHotspotClusters([], new Map()), []);

    const pDist = computePriorityDistribution([]);
    assert.equal(pDist.length, 4);
    assert.ok(pDist.every((item) => item.count === 0));
  });

  it('computes accurate summary, resolution rate, avg resolution time, categories, trends & hotspots', () => {
    const reports = [
      {
        id: 1,
        category: 'Plastic Waste',
        status: 'resolved',
        latitude: 28.6139,
        longitude: 77.209,
        created_at: '2026-12-20T10:00:00.000Z',
        resolved_at: '2026-12-20T14:00:00.000Z', // 4h
        priority_score: 40,
      },
      {
        id: 2,
        category: 'Hazardous Waste',
        status: 'submitted',
        latitude: 28.6142,
        longitude: 77.2094,
        created_at: '2026-12-21T08:00:00.000Z',
        resolved_at: null,
        priority_score: 85,
      },
      {
        id: 3,
        category: 'Hazardous Waste',
        status: 'assigned',
        latitude: 28.6145,
        longitude: 77.2098,
        created_at: '2026-12-21T12:00:00.000Z',
        resolved_at: null,
        priority_score: 70,
      },
      {
        id: 4,
        category: 'Other',
        status: 'rejected',
        latitude: 28.7,
        longitude: 77.3,
        created_at: '2026-12-22T09:00:00.000Z',
        resolved_at: null,
        priority_score: 12,
      },
    ];

    const summary = computeSummaryMetrics(reports);
    assert.equal(summary.totalReports, 4);
    assert.equal(summary.pendingReports, 1);
    assert.equal(summary.assignedReports, 1);
    assert.equal(summary.collectedReports, 0);
    assert.equal(summary.resolvedReports, 1);
    assert.equal(summary.rejectedReports, 1);
    // 1 resolved out of (4 - 1 rejected) = 33.3%
    assert.equal(summary.resolutionRate, 33.3);
    assert.equal(summary.avgResolutionTimeHours, 4);

    const catDist = computeCategoryDistribution(reports);
    assert.equal(catDist[0].category, 'Hazardous Waste');
    assert.equal(catDist[0].count, 2);

    const dailyTrends = computeReportingTrends(reports, 'daily');
    assert.equal(dailyTrends.length, 3);
    assert.equal(dailyTrends[1].period, '2026-12-21');
    assert.equal(dailyTrends[1].count, 2);

    const weeklyTrends = computeReportingTrends(reports, 'weekly');
    // 2026-12-20 is Sunday (week of 2026-12-14); 2026-12-21 & 2026-12-22 are in week of 2026-12-21
    assert.equal(weeklyTrends.length, 2);
    assert.equal(weeklyTrends[0].count, 1);
    assert.equal(weeklyTrends[1].count, 3);

    const enrichedById = new Map([
      [2, { priority: { score: 85, level: 'critical' } }],
      [3, { priority: { score: 70, level: 'high' } }],
    ]);
    const hotspots = computeHotspotClusters(reports, enrichedById, { radiusKm: 1.0, minReports: 2 });
    assert.equal(hotspots.length, 1);
    assert.equal(hotspots[0].reportCount, 2);
    assert.equal(hotspots[0].priorityLevel, 'critical');
  });

  it('computes collector performance metrics and average collection duration', () => {
    const collectors = [
      { id: 10, full_name: 'Jordan Rivera', email: 'jordan@test.local' },
    ];
    const reports = [
      { id: 1, assigned_collector_id: 10, status: 'assigned' },
      { id: 2, assigned_collector_id: 10, status: 'resolved' },
    ];
    const assignments = [
      {
        collector_id: 10,
        collection_started_at: '2026-12-22T10:00:00.000Z',
        collected_at: '2026-12-22T10:45:00.000Z', // 45 min
      },
      {
        collector_id: 10,
        collection_started_at: '2026-12-22T12:00:00.000Z',
        collected_at: '2026-12-22T13:15:00.000Z', // 75 min
      },
    ];

    const perf = computeCollectorPerformance(collectors, reports, assignments);
    assert.equal(perf.length, 1);
    assert.equal(perf[0].assignedTasks, 1);
    assert.equal(perf[0].pendingTasks, 1);
    assert.equal(perf[0].completedCollections, 2);
    assert.equal(perf[0].avgCollectionDurationMinutes, 60);
  });
});

describe('GET /api/admin/analytics RBAC & Privacy (M5)', () => {
  let tmpDir;
  let server;
  let base;
  let closeDatabase;
  let adminCookie;
  let collectorCookie;
  let citizenCookie;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecotrack-m5-api-'));
    process.env.DB_PATH = path.join(tmpDir, 'test.db');
    process.env.UPLOADS_DIR = path.join(tmpDir, 'uploads');
    process.env.NODE_ENV = 'test';

    const dbMod = await import('../src/db/index.js');
    closeDatabase = dbMod.closeDatabase;
    const db = dbMod.initializeDatabase();

    const { hashPassword } = await import('../src/utils/auth.js');
    const pw = hashPassword('TestPass123!');
    db.prepare('INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, ?)').run('Admin', 'admin@m5.local', pw, 'admin');
    const colId = db.prepare('INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, ?)').run('Collector', 'col@m5.local', pw, 'collector').lastInsertRowid;
    const citId = db.prepare('INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, ?)').run('Citizen', 'cit@m5.local', pw, 'citizen').lastInsertRowid;

    // Seed report with sensitive private note & QR code to ensure analytics never leaks them
    const rId = db.prepare(
      `INSERT INTO waste_reports (
        citizen_id, reporter_id, category, title, description, latitude, longitude,
        image_path, photo_url, status, collection_notes, assigned_collector_id
      ) VALUES (?, ?, 'Plastic Waste', 'Plastic Waste', 'Public report', 28.6139, 77.209, '/uploads/reports/x.png', '/uploads/reports/x.png', 'collected', 'SECRET_COLLECTOR_NOTE', ?)`
    ).run(citId, citId, colId).lastInsertRowid;

    db.prepare(
      `INSERT INTO report_assignments (
        report_id, collector_id, assigned_by, verification_code, collection_notes,
        collection_started_at, collected_at, is_active
      ) VALUES (?, ?, 1, 'SECRET-QR-CODE-9999', 'SECRET_COLLECTOR_NOTE', '2026-12-22T10:00:00Z', '2026-12-22T10:30:00Z', 1)`
    ).run(rId, colId);

    const { default: app } = await import('../src/app.js');
    server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    base = `http://127.0.0.1:${server.address().port}`;

    const login = async (email) => {
      const res = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'TestPass123!' }),
      });
      return (res.headers.get('set-cookie') || '').split(';')[0];
    };

    adminCookie = await login('admin@m5.local');
    collectorCookie = await login('col@m5.local');
    citizenCookie = await login('cit@m5.local');
  });

  after(() => {
    server?.close();
    closeDatabase?.();
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('rejects unauthenticated, citizen, and collector requests', async () => {
    assert.equal((await fetch(`${base}/api/admin/analytics`)).status, 401);
    assert.equal((await fetch(`${base}/api/admin/analytics`, { headers: { Cookie: citizenCookie } })).status, 403);
    assert.equal((await fetch(`${base}/api/admin/analytics`, { headers: { Cookie: collectorCookie } })).status, 403);
  });

  it('returns real analytics to admin without leaking private notes or QR codes', async () => {
    const res = await fetch(`${base}/api/admin/analytics?trend=weekly`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.ok(!text.includes('SECRET_COLLECTOR_NOTE'));
    assert.ok(!text.includes('SECRET-QR-CODE-9999'));

    const data = JSON.parse(text);
    assert.equal(data.summary.totalReports, 1);
    assert.equal(data.summary.collectedReports, 1);
    assert.equal(data.trends.granularity, 'weekly');
    assert.equal(data.collectorPerformance.length, 1);
    assert.equal(data.collectorPerformance[0].avgCollectionDurationMinutes, 30);
  });
});
