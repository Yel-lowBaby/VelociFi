const express = require('express');
const router = express.Router();
const {
    updateBusinessProfile,
    uploadBusinessLogo,
    uploadLogo,
    getBusinessProfile,
    addTeamMember,
    getTeamMembers,
    removeTeamMember,
    bulkDisbursement,
    createSubAccount,
    deleteSubAccount,
    getSubAccounts,
    generateInvoice
} = require('../controllers/businessController');
const { protect } = require('../middlewares/auth');
const { requireEmailVerification } = require('../middlewares/roles');

router.use(protect);
router.use(requireEmailVerification);

router.get('/profile', getBusinessProfile);
router.patch('/profile', updateBusinessProfile);
router.post('/logo', uploadLogo, uploadBusinessLogo);
router.get('/team', getTeamMembers);
router.post('/team', addTeamMember);
router.delete('/team/:userId', removeTeamMember);
router.post('/disburse', bulkDisbursement);
router.get('/sub-accounts', getSubAccounts);
router.delete('/sub-accounts/:subAccountId', deleteSubAccount);
router.post('/sub-accounts', createSubAccount);
router.post('/invoice', generateInvoice);

module.exports = router;