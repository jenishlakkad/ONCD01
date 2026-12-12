const express = require('express');
const db = require('../db/postgres');
const { asyncRoute } = require('../middleware/errorHandler');
const requireAdmin = require('../middleware/requireAdminPostgres');
const requirePermission = require('../middleware/requirePermission');

// PostgreSQL counterpart to server/routes/adminRoles.js (SQLite). Parallel/
// isolated file only — NOT mounted in app.js. Read-only, no writes.
//
// Ordering note: `ORDER BY id` is numeric — unaffected by collation.

const router = express.Router();
router.use(requireAdmin, requirePermission('roles', 'view'));

router.get('/', asyncRoute(async (req, res) => {
  const [roles, perms, members] = await Promise.all([
    db.all('SELECT id, name, description FROM roles ORDER BY id'),
    db.all('SELECT role_id, module, access FROM role_permissions'),
    db.all("SELECT role_id, full_name, status FROM admin_users ORDER BY full_name"),
  ]);
  const data = roles.map((r) => {
    const id = Number(r.id);
    const mine = members.filter((m) => Number(m.role_id) === id);
    return {
      ...r, id,
      userCount: mine.length,
      members: mine.map((m) => ({ name: m.full_name, suspended: m.status === 'suspended' })),
      permissions: Object.fromEntries(perms.filter((p) => Number(p.role_id) === id).map((p) => [p.module, p.access])),
    };
  });
  res.json({ data });
}));

module.exports = router;
