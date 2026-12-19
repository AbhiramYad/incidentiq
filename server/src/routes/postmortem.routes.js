const { Router } = require('express');
const validate = require('../middleware/validate');
const { numberParams } = require('../validators/incident.validator');
const v = require('../validators/postmortem.validator');
const controller = require('../controllers/postmortem.controller');

// Mounted at /api/incidents/:number/postmortem (auth is applied by the parent router)
const router = Router({ mergeParams: true });

router.get('/', validate({ params: numberParams }), controller.get);
router.get('/export', validate({ params: numberParams }), controller.exportMarkdown);
router.post('/', validate({ params: numberParams, body: v.generateSchema }), controller.generate);
router.patch('/', validate({ params: numberParams, body: v.updatePostMortemSchema }), controller.update);
router.post('/action-items', validate({ params: numberParams, body: v.createActionItemSchema }), controller.addActionItem);
router.patch('/action-items/:itemId', validate({ params: v.actionItemParams, body: v.updateActionItemSchema }), controller.updateActionItem);
router.delete('/action-items/:itemId', validate({ params: v.actionItemParams }), controller.removeActionItem);

module.exports = router;
