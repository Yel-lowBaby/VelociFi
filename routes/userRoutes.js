const express = require('express');
const router = express.Router();
const multer = require('multer');

const {
    getMyProfile,
    updateMyProfile,
    changePassword,
    setTransactionPin,
    uploadAvatar,
    setDefaultCurrency,
    setTransferTag,
    getAccountDetails,
    addWallet,
    deactivateAccount
} = require('../controllers/userController');

const { protect } = require('../middlewares/auth')
const { restrictTo, requireEmailVerification } = require('../middlewares/roles');

// Multer config for avatar upload
const upload = multer({ dest: 'uploads/' });

// All routes below require authentication
router.use(protect);

router.get('/me', getMyProfile);
router.patch('/update-me', updateMyProfile);
router.patch('/change-password', changePassword);
router.patch('/set-pin', requireEmailVerification, setTransactionPin);
router.post('/upload-avatar', upload.single('avatar'), uploadAvatar);
router.patch('/set-default-currency', setDefaultCurrency);
router.patch('/set-transfer-tag', setTransferTag);
router.get('/account', getAccountDetails);
router.post('/add-wallet', requireEmailVerification, addWallet);
router.delete('/deactivate', deactivateAccount);

module.exports = router;
