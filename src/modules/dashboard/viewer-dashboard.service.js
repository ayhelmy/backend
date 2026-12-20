'use strict';

/**
 * Platform viewer dashboard — GET /api/v1/dashboard/viewer.
 * Read-only, platform-wide monitoring: institutions, users, simulations,
 * catalogs, simulation usage and recent platform activity. No actions.
 */

const { pool } = require('../../config/database');
const institutionsService = require('../institutions/institutions.service');
const usersService = require('../users/users.service');
const catalogService = require('../simulation-catalogs/catalog.service');
const activityService = require('./dashboard-activity.service');
const content = require('./content-dashboard.service');

const int = (v) => parseInt(v ?? 0, 10) || 0;

/** Users per role (a user with two roles counts in both) + new sign-ups. */
async function userStats() {
  const [{ rows: byRole }, { rows: [recent] }] = await Promise.all([
    pool.query(`
      SELECT r.name, r.label, COUNT(DISTINCT u.id) AS total
        FROM roles r
        LEFT JOIN user_roles ur ON ur.role_id = r.id
        LEFT JOIN users u ON u.id = ur.user_id AND u.deleted_at IS NULL
       WHERE r.label NOT LIKE '[DEPRECATED]%' AND r.name <> 'guest'
       GROUP BY r.name, r.label
       ORDER BY total DESC, r.label`),
    pool.query(`
      SELECT COUNT(*) FILTER (WHERE created_at    >= NOW() - INTERVAL '30 days') AS new_30d,
             COUNT(*) FILTER (WHERE last_login_at >= NOW() - INTERVAL '7 days')  AS active_7d,
             COUNT(*) FILTER (WHERE last_login_at >= NOW() - INTERVAL '30 days') AS active_30d
        FROM users WHERE deleted_at IS NULL`),
  ]);
  return {
    byRole: byRole.map((r) => ({ role: r.name, label: r.label, total: int(r.total) })),
    newLast30Days: int(recent.new_30d),
    activeLast7Days: int(recent.active_7d),
    activeLast30Days: int(recent.active_30d),
  };
}

/** Simulation sessions over the last 30 days: totals, daily trend, top simulations. */
async function usageStats() {
  const [{ rows: [totals] }, { rows: daily }, { rows: top }] = await Promise.all([
    pool.query(`
      SELECT COUNT(*)                                   AS sessions,
             COUNT(*) FILTER (WHERE status = 'completed') AS completed,
             COUNT(DISTINCT user_id)                    AS learners,
             ROUND(AVG(score / NULLIF(max_score, 0) * 100) FILTER (WHERE status = 'completed'), 1) AS avg_score_pct
        FROM simulation_sessions
       WHERE started_at >= NOW() - INTERVAL '30 days'`),
    pool.query(`
      SELECT to_char(d::date, 'YYYY-MM-DD') AS day, COUNT(s.id) AS sessions
        FROM generate_series(CURRENT_DATE - INTERVAL '29 days', CURRENT_DATE, INTERVAL '1 day') d
        LEFT JOIN simulation_sessions s ON s.started_at::date = d::date
       GROUP BY d ORDER BY d`),
    pool.query(`
      SELECT sim.id, sim.title, COUNT(s.id) AS sessions,
             COUNT(DISTINCT s.user_id) AS learners,
             COUNT(*) FILTER (WHERE s.status = 'completed') AS completed
        FROM simulation_sessions s
        JOIN simulations sim ON sim.id = s.simulation_id AND sim.deleted_at IS NULL
       WHERE s.started_at >= NOW() - INTERVAL '30 days'
       GROUP BY sim.id, sim.title
       ORDER BY sessions DESC
       LIMIT 8`),
  ]);
  const sessions = int(totals.sessions);
  return {
    sessionsLast30Days: sessions,
    completedLast30Days: int(totals.completed),
    completionRatePct: sessions ? Math.round((int(totals.completed) / sessions) * 1000) / 10 : null,
    learnersLast30Days: int(totals.learners),
    avgScorePct: totals.avg_score_pct == null ? null : Number(totals.avg_score_pct),
    daily: daily.map((r) => ({ day: r.day, sessions: int(r.sessions) })),
    topSimulations: top.map((r) => ({
      id: r.id, title: r.title,
      sessions: int(r.sessions), learners: int(r.learners), completed: int(r.completed),
    })),
  };
}

/** Audit volume over the last 7 days, by action. */
async function auditStats() {
  const { rows } = await pool.query(`
    SELECT action, COUNT(*) AS total
      FROM audit_logs
     WHERE occurred_at >= NOW() - INTERVAL '7 days'
     GROUP BY action
     ORDER BY total DESC
     LIMIT 8`);
  const byAction = rows.map((r) => ({ action: r.action, total: int(r.total) }));
  return { eventsLast7Days: byAction.reduce((n, r) => n + r.total, 0), byAction };
}

module.exports = async function getViewerDashboard() {
  const [
    institutionCounts, userCounts, users, institutionOverview,
    simulations, catalogs, rootCatalogs, needsAttention, catalogAssignment,
    usage, audit, recentActivity,
  ] = await Promise.all([
    institutionsService.countByStatus(),
    usersService.countByStatus({}),
    userStats(),
    institutionsService.listOverview(),
    content.simulationCounts(),
    content.catalogCounts(),
    content.catalogOverview(),
    content.needsAttention(),
    catalogService.platformAssignmentOverview(),
    usageStats(),
    auditStats(),
    activityService.getRecentActivity({ limit: 20 }),
  ]);

  return {
    role: 'platform_viewer',
    scope: { institution_id: null, department_id: null, academic_year_id: null, semester_term_id: null },
    kpis: {
      totalInstitutions: institutionCounts.total,
      activeInstitutions: institutionCounts.active,
      suspendedInstitutions: institutionCounts.suspended,
      totalUsers: userCounts.total,
      activeUsers: userCounts.active,
      pendingUsers: userCounts.pending ?? 0,
      suspendedUsers: userCounts.suspended ?? 0,
      newUsersLast30Days: users.newLast30Days,
      totalSimulations: simulations.total,
      activeSimulations: simulations.byStatus.active,
      totalCatalogs: catalogs.total,
      webglBuildsFailed: simulations.webgl.failed,
      sessionsLast30Days: usage.sessionsLast30Days,
      auditEventsLast7Days: audit.eventsLast7Days,
    },
    sections: {
      users,
      institutionOverview: institutionOverview.slice(0, 20),
      simulations,
      catalogs,
      rootCatalogs,
      simulationsNeedingAttention: needsAttention,
      catalogAssignment,
      usage,
      audit,
    },
    quick_actions: [
      { label: 'Institutions', href: '/institutions' },
      { label: 'Users', href: '/users' },
      { label: 'Simulation Catalogs', href: '/simulation-catalogs' },
      { label: 'Audit Logs', href: '/audit-logs' },
    ],
    notifications: { unread: 0, recent: [] },
    messages: { unread: 0, recent: [] },
    recent_activity: recentActivity,
  };
};
