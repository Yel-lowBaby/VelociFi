const express = require('express');
const router = express.Router();
const {
    getDashboardStats,
    getAllUsers,
    getUser,
    suspendUser,
    unsuspendUser,
    freezeAccount,
    unfreezeAccount,
    approveKYC,
    rejectKYC,
    submitKYC,
    uploadKYCDocument,
    getAllTransactions,
    flagTransaction,
    reverseTransaction,
    updateTransferLimits,
    reactivateAccount
} = require('../controllers/adminController');
const { protect } = require('../middlewares/auth');
const { requireEmailVerification, restrictTo } = require('../middlewares/roles');

// KYC submission - any authenticated user
router.post(
    '/kyc/submit',
    protect,
    requireEmailVerification,
    uploadKYCDocument,
    submitKYC
);

// All routes below are admin only
router.use(protect);
router.use(restrictTo('admin'));

router.get('/dashboard', getDashboardStats);
router.get('/users', getAllUsers);
router.get('/users/:userId', getUser);
router.patch('/users/:userId/suspend', suspendUser);
router.patch('/users/:userId/unsuspend', unsuspendUser);
router.patch('/users/:userId/freeze', freezeAccount);
router.patch('/users/:userId/unfreeze', unfreezeAccount);
router.patch('/users/:userId/kyc/approve', approveKYC);
router.patch('/users/:userId/kyc/reject', rejectKYC);
router.patch('/users/:userId/limits', updateTransferLimits);
router.get('/transactions', getAllTransactions);
router.patch('/transactions/:reference/flag', flagTransaction);
router.patch('/transactions/:reference/reverse', reverseTransaction);
router.patch('/users/:userId/reactivate', reactivateAccount);

module.exports = router;