'use strict';

/**
 * Cross-institution access helpers — RBAC v2.
 *
 * "Platform read" = may READ data of every institution (institutions, users,
 * catalogs, simulations, audit). Held by super_admin and platform_viewer; the
 * marker is `institutions.view_all`, which only those two roles hold.
 * Only use it on read paths: write paths keep their own checks, which is what
 * keeps platform_viewer read-only.
 */

function hasPlatformReadAccess(actor) {
  return !!actor?.permissions?.includes('institutions.view_all');
}

/**
 * A platform-wide reader that may not launch simulations (platform_viewer).
 * super_admin also has platform read but holds simulations.launch.
 */
function isLaunchBlockedViewer(actor) {
  return hasPlatformReadAccess(actor) && !actor.permissions.includes('simulations.launch');
}

module.exports = { hasPlatformReadAccess, isLaunchBlockedViewer };
