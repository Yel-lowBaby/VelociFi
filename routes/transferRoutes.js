const express = require('express');
const router = express.Router();
const {
    lookupRecipient,
    previewTransfer,
    internalTransfer,
    addBeneficiary,
    getBeneficiaries,
    removeBeneficiary,
    getTransactionHistory,
    getTransaction
} = require('../controllers/transferController');
const { protect } = require('../middlewares/auth');
const { requireEmailVerification, requireKYC } = require('../middlewares/roles');

router.use(protect);
router.use(requireEmailVerification);
router.use(requireKYC);

router.get('/lookup/:identifier', lookupRecipient);
router.post('/preview', previewTransfer);
router.post('/send', internalTransfer);
router.get('/beneficiaries', getBeneficiaries);
router.post('/beneficiaries', addBeneficiary);
router.delete('/beneficiaries/:accountNumber', removeBeneficiary);
router.get('/history', getTransactionHistory);
router.get('/history/:reference', getTransaction);

module.exports = router;