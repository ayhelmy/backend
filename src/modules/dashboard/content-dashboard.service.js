'use strict';

/**
 * Content-manager dashboard — GET /api/v1/dashboard/content.
 * Platform-wide simulation + catalog information only: no users, courses,
 * institutions, messages or notifications.
 */

const { pool } = require('../../config/database');

const RECENT_LIMIT = 8;
const ATTENTION_LIMIT = 8;

const int = (v) => parseInt(v ?? 0, 10) || 0;

async function simulationCounts() {
  const { rows: [r] } = await pool.query(`
    SELECT COUNT(*)                                                    AS total,
           COUNT(*) FILTER (WHERE status = 'active')                   AS active,
           COUNT(*) FILTER (WHERE status = 'draft')                    AS draft,
           COUNT(*) FILTER (WHERE status = 'deprecated')               AS deprecated,
           COUNT(*) FILTER (WHERE visibility = 'private')              AS vis_private,
           COUNT(*) FILTER (WHERE visibility = 'institution')          AS vis_institution,
           COUNT(*) FILTER (WHERE visibility = 'demo_public')          AS vis_demo_public,
           COUNT(*) FILTER (WHERE visibility = 'demo_and_institution') AS vis_demo_and_institution,
           COUNT(*) FILTER (WHERE launch_type = 'webgl')               AS webgl,
           COUNT(*) FILTER (WHERE launch_type = 'webgl' AND build_status = 'ready')      AS build_ready,
           COUNT(*) FILTER (WHERE launch_type = 'webgl' AND build_status = 'failed')     AS build_failed,
           COUNT(*) FILTER (WHERE launch_type = 'webgl' AND build_status = 'processing') AS build_processing,
           COUNT(*) FILTER (WHERE is_featured)                         AS featured,
           COUNT(*) FILTER (WHERE thumbnail_url IS NULL OR thumbnail_url = '') AS no_thumbnail,
           COUNT(*) FILTER (WHERE NOT EXISTS (
             SELECT 1 FROM simulation_catalog_items sci
               JOIN simulation_catalogs c ON c.id = sci.catalog_id AND c.deleted_at IS NULL
              WHERE sci.simulation_id = simulations.id))               AS uncataloged,
           COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days') AS added_30d
      FROM simulations
     WHERE deleted_at IS NULL
  `);
  return {
    total: int(r.total),
    byStatus: { active: int(r.active), draft: int(r.draft), deprecated: int(r.deprecated) },
    byVisibility: {
      private: int(r.vis_private),
      institution: int(r.vis_institution),
      demo_public: int(r.vis_demo_public),
      demo_and_institution: int(r.vis_demo_and_institution),
    },
    webgl: {
      total: int(r.webgl),
      ready: int(r.build_ready),
      failed: int(r.build_failed),
      processing: int(r.build_processing),
    },
    featured: int(r.featured),
    withoutThumbnail: int(r.no_thumbnail),
    uncataloged: int(r.uncataloged),
    addedLast30Days: int(r.added_30d),
  };
}

async function catalogCounts() {
  const { rows: [r] } = await pool.query(`
    SELECT COUNT(*)                                        AS total,
           COUNT(*) FILTER (WHERE parent_id IS NULL)       AS roots,
           COUNT(*) FILTER (WHERE status = 'active')       AS active,
           COUNT(*) FILTER (WHERE status = 'draft')        AS draft,
           COUNT(*) FILTER (WHERE status = 'archived')     AS archived,
           COUNT(*) FILTER (WHERE NOT EXISTS (
             SELECT 1 FROM simulation_catalog_items sci WHERE sci.catalog_id = c.id)
             AND NOT EXISTS (
             SELECT 1 FROM simulation_catalogs ch WHERE ch.parent_id = c.id AND ch.deleted_at IS NULL)
           )                                               AS empty,
           COALESCE(MAX(depth), 0) + 1                     AS max_levels
      FROM simulation_catalogs c
     WHERE deleted_at IS NULL
  `);
  return {
    total: int(r.total),
    roots: int(r.roots),
    byStatus: { active: int(r.active), draft: int(r.draft), archived: int(r.archived) },
    empty: int(r.empty),
    maxLevels: int(r.total) ? int(r.max_levels) : 0,
  };
}

// Each simulation with its first catalog (by catalog name) for linking.
const SIM_ROW = `
  s.id, s.title, s.status, s.visibility, s.launch_type, s.build_status,
  s.thumbnail_url, s.is_featured, s.created_at, s.updated_at,
  cat.id AS catalog_id, cat.name AS catalog_name
`;
const SIM_CATALOG_JOIN = `
  LEFT JOIN LATERAL (
    SELECT c.id, c.name FROM simulation_catalog_items sci
      JOIN simulation_catalogs c ON c.id = sci.catalog_id AND c.deleted_at IS NULL
     WHERE sci.simulation_id = s.id
     ORDER BY c.name LIMIT 1
  ) cat ON TRUE
`;

function mapSim(r) {
  return {
    id: r.id,
    title: r.title,
    status: r.status,
    visibility: r.visibility,
    launchType: r.launch_type ?? null,
    buildStatus: r.build_status ?? null,
    thumbnailUrl: r.thumbnail_url ?? null,
    isFeatured: !!r.is_featured,
    catalogId: r.catalog_id ?? null,
    catalogName: r.catalog_name ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

async function recentSimulations() {
  const { rows } = await pool.query(`
    SELECT ${SIM_ROW} FROM simulations s ${SIM_CATALOG_JOIN}
     WHERE s.deleted_at IS NULL
     ORDER BY s.updated_at DESC
     LIMIT $1`, [RECENT_LIMIT]);
  return rows.map(mapSim);
}

/** Simulations that need content work: failed build, no catalog, or no thumbnail. */
async function needsAttention() {
  const { rows } = await pool.query(`
    SELECT ${SIM_ROW},
           CASE
             WHEN s.launch_type = 'webgl' AND s.build_status = 'failed' THEN 'build_failed'
             WHEN cat.id IS NULL                                         THEN 'uncataloged'
             ELSE 'no_thumbnail'
           END AS issue
      FROM simulations s ${SIM_CATALOG_JOIN}
     WHERE s.deleted_at IS NULL
       AND (
         (s.launch_type = 'webgl' AND s.build_status = 'failed')
         OR cat.id IS NULL
         OR s.thumbnail_url IS NULL OR s.thumbnail_url = ''
       )
     ORDER BY CASE
                WHEN s.launch_type = 'webgl' AND s.build_status = 'failed' THEN 0
                WHEN cat.id IS NULL THEN 1
                ELSE 2
              END, s.updated_at DESC
     LIMIT $1`, [ATTENTION_LIMIT]);
  return rows.map((r) => ({ ...mapSim(r), issue: r.issue }));
}

/** Root catalogs with total simulations across their whole subtree. */
async function catalogOverview() {
  const { rows } = await pool.query(`
    SELECT root.id, root.name, root.status, root.visibility, root.updated_at,
           (SELECT COUNT(*) FROM simulation_catalogs d
             WHERE d.root_catalog_id = root.id AND d.id <> root.id AND d.deleted_at IS NULL) AS sub_catalogs,
           (SELECT COUNT(DISTINCT sci.simulation_id)
              FROM simulation_catalog_items sci
              JOIN simulation_catalogs d ON d.id = sci.catalog_id AND d.deleted_at IS NULL
              JOIN simulations s ON s.id = sci.simulation_id AND s.deleted_at IS NULL
             WHERE d.id = root.id OR d.root_catalog_id = root.id) AS simulations
      FROM simulation_catalogs root
     WHERE root.deleted_at IS NULL AND root.parent_id IS NULL
     ORDER BY root.sort_order, root.name
  `);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    status: r.status,
    visibility: r.visibility,
    subCatalogs: int(r.sub_catalogs),
    simulations: int(r.simulations),
    updatedAt: r.updated_at,
  }));
}

async function getContentDashboard() {
  const [simulations, catalogs, recent, attention, rootCatalogs] = await Promise.all([
    simulationCounts(),
    catalogCounts(),
    recentSimulations(),
    needsAttention(),
    catalogOverview(),
  ]);

  return {
    role: 'content_manager',
    scope: { institution_id: null, department_id: null, academic_year_id: null, semester_term_id: null },
    kpis: {
      totalSimulations: simulations.total,
      activeSimulations: simulations.byStatus.active,
      draftSimulations: simulations.byStatus.draft,
      totalCatalogs: catalogs.total,
      rootCatalogs: catalogs.roots,
      emptyCatalogs: catalogs.empty,
      webglBuildsReady: simulations.webgl.ready,
      webglBuildsFailed: simulations.webgl.failed,
      webglBuildsProcessing: simulations.webgl.processing,
      uncatalogedSimulations: simulations.uncataloged,
      simulationsWithoutThumbnail: simulations.withoutThumbnail,
      featuredSimulations: simulations.featured,
      simulationsAddedLast30Days: simulations.addedLast30Days,
    },
    sections: {
      simulations,
      catalogs,
      rootCatalogs,
      recentSimulations: recent,
      needsAttention: attention,
    },
    quick_actions: [
      { label: 'Manage Simulation Catalogs', href: '/simulation-catalogs' },
      { label: 'Browse Simulations', href: '/simulations' },
    ],
    notifications: { unread: 0, recent: [] },
    messages: { unread: 0, recent: [] },
    recent_activity: [],
  };
}

module.exports = getContentDashboard;
// Reused by the platform_viewer dashboard.
module.exports.simulationCounts = simulationCounts;
module.exports.catalogCounts = catalogCounts;
module.exports.recentSimulations = recentSimulations;
module.exports.needsAttention = needsAttention;
module.exports.catalogOverview = catalogOverview;
