const { Router } = require('express');
const validate = require('../middleware/validate');
const { requireAuth } = require('../middleware/auth');
const v = require('../validators/incident.validator');
const controller = require('../controllers/incident.controller');
const postMortemRoutes = require('./postmortem.routes');

const router = Router();
router.use(requireAuth);

router.get('/', validate({ query: v.listIncidentsQuery }), controller.list);
router.get('/:number', validate({ params: v.numberParams }), controller.get);
router.patch('/:number', validate({ params: v.numberParams, body: v.updateIncidentSchema }), controller.update);
router.post('/:number/acknowledge', validate({ params: v.numberParams }), controller.acknowledge);
router.post('/:number/resolve', validate({ params: v.numberParams, body: v.resolveSchema }), controller.resolve);
router.post('/:number/reopen', validate({ params: v.numberParams }), controller.reopen);
router.post('/:number/notes', validate({ params: v.numberParams, body: v.noteSchema }), controller.addNote);
router.post('/:number/triage', validate({ params: v.numberParams }), controller.triage);
router.post('/:number/triage/feedback', validate({ params: v.numberParams, body: v.feedbackSchema }), controller.triageFeedback);

router.use('/:number/postmortem', postMortemRoutes);

module.exports = router;
