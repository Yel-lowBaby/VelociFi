const express = require('express');
const router = express.Router();

const {
    getBalances,
    getExchangeRates,
    previewExchange,
    exchangeCurrency,
    initializeFunding,
    verifyFunding,
    paystackWebhook,
    simulateFunding,
} = require('../controllers/walletController');

// Add this route
const { protect } = require('../middlewares/auth');
const { requireEmailVerification, requireKYC } = require('../middlewares/roles');

router.use(protect);
router.use(requireEmailVerification);

router.get('/balances', getBalances);
router.get('/rates', getExchangeRates);
router.post('/preview-exchange', previewExchange);
router.post('/exchange', requireKYC, exchangeCurrency);
router.post('/fund/initialize', requireKYC, initializeFunding);
router.get('/fund/verify/:reference', requireKYC, verifyFunding);
router.post('/fund/simulate', requireKYC, simulateFunding);

module.exports = router;