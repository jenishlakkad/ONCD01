const express = require('express');
const db = require('../db/postgres');
const { asyncRoute } = require('../middleware/errorHandler');
const { PUBLIC_FROM, publicWhere } = require('../lib/publicProducts');
const { isMemberId, sessionCustomerId, onlyExclusiveSql, collectionLabels } = require('../lib/exclusive');

// The members' side of the Exclusive Collection (lib/exclusive.js): the
// collection's name and intro for its page. Anyone who isn't a member gets
// the exact answer an unknown /api address gets (app.js), so this endpoint
// can't be used to learn that the collection exists. The pieces themselves
// come from GET /api/products?collection=exclusive.
const router = express.Router();

router.get('/', asyncRoute(async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  if (!(await isMemberId(sessionCustomerId(req)))) return res.status(404).json({ error: 'Not found.' });
  const [labels, where, only] = await Promise.all([collectionLabels(), publicWhere(req), onlyExclusiveSql(req)]);
  const rows = await db.all(`SELECT p.type, COUNT(*)::int AS n ${PUBLIC_FROM} WHERE ${where}${only} GROUP BY p.type`);
  const counts = { diamond: 0, jewelry: 0, gemstone: 0 };
  for (const r of rows) counts[r.type] = r.n;
  res.json({
    data: {
      kicker: labels.kicker, title: labels.title, subtitle: labels.subtitle, navLabel: labels.navLabel,
      badge: labels.badge, href: labels.href,
      counts: { ...counts, total: counts.diamond + counts.jewelry + counts.gemstone },
    },
  });
}));

module.exports = router;
