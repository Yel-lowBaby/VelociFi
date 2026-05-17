const User = require('../models/User');
const Account = require('../models/Account');
const Transaction = require('../models/Transaction');
const AppError = require('../middlewares/errorHandler');
const cloudinary = require('../config/cloudinary');
const multer = require('multer');

// Multer config for KYC documents
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, 'uploads/');
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `${uniqueSuffix}-${file.originalname}`);
  },
});

const fileFilter = (req, file, cb) => {
  if (file.mimetype.startsWith('image/') || file.mimetype === 'application/pdf') {
    cb(null, true);
  } else {
    cb(new AppError('Only images and PDFs are allowed.', 400), false);
  }
};

const upload = multer({ storage, fileFilter });
exports.uploadKYCDocument = upload.single('document');

// DASHBOARD STATS
exports.getDashboardStats = async (req, res, next) => {
    try {
        const [
            totalUsers,
            totalBusinesses,
            totalTransactions,
            pendingKYC,
            suspendedUsers,
            totalVolume
        ] = await Promise.all([
            User.countDocuments({ role: 'individual' }),
            User.countDocuments({ role: 'business' }),
            Transaction.countDocuments({ status: 'completed' }),
            User.countDocuments({ 'kyc.status': 'pending' }),
            User.countDocuments({ isSuspended: true }),
            Transaction.aggregate([
                { $match: { status: 'completed' } },
                { $group: { _id: '$currency', total: { $sum: '$amount' } } },
            ]),
        ]);

        res.status(200).json({
            status: 'success',
            data: {
                stats: {
                    totalUsers,
                    totalBusinesses,
                    totalTransactions,
                    pendingKYC,
                    suspendedUsers,
                    totalVolume
                },
            },
        });

    } catch(error) {
        next(error);
    }
};

// GET ALL USERS
exports.getAllUsers = async (req, res, next) => {
    try {
        const {
            page = 1,
            limit = 20,
            role,
            isEmailVerified,
            isSuspended,
            kycStatus,
            search
        } = req.query;

        const query = {};

        if (role) query.role = role;
        if (isEmailVerified !== undefined) query.isEmailVerified = isEmailVerified === 'true';
        if (isSuspended !== undefined) query.isSuspended = isSuspended === 'true';
        if (kycStatus) query['kyc.status'] = kycStatus;

        if (search) {
            query.$or = [
                { firstName: { $regex: search, $options: 'i' } },
                { lastName: { $regex: search, $options: 'i' } },
                { email: { $regex: search, $options: 'i' } },
                { phone: { $regex: search, $options: 'i' } },
            ];
        }

        const pageNum = parseInt(page);
        const limitNum = parseInt(limit);
        const skip = (pageNum - 1) * limitNum;

        const [users, total] = await Promise.all([
            User.find(query)
                .select('-refreshToken')
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limitNum),
            User.countDocuments(query),
        ]);

        res.status(200).json({
            status: 'success',
            results: users.length,
            pagination: {
                total,
                page: pageNum,
                pages: Math.ceil(total / limitNum),
                limit: limitNum
            },
            data: { users }
        });

    } catch(error) {
        next(error);
    }
};

// GET SINGLE USER
exports.getUser = async (req, res, next) => {
    try {
        const user = await User.findById(req.params.userId).select('-refreshToken');
        if (!user) {
            return next(new AppError('User not found.', 404));
        }

        const account = await Account.findOne({ user: req.params.userId });

        res.status(200).json({
            status: 'success',
            data: { user, account }
        });

    } catch(error) {
        next(error);
    }
};

// SUSPEND USER
exports.suspendUser = async (req, res, next) => {
    try {
        const { reason } = req.body;

        if (!reason) {
            return next(new AppError('Please provide a reason for suspension.', 400));
        }

        const user = await User.findById(req.params.userId);
        if (!user) {
            return next(new AppError('User not found.', 404));
        }

        if (user.role === 'admin') {
            return next(new AppError('Cannot suspend an admin account.', 400));
        }

        if (user.isSuspended) {
            return next(new AppError('User is already suspended.', 400));
        }

        user.isSuspended = true;
        user.isActive = false;
        user.refreshToken = undefined;
        await user.save({ validateBeforeSave: false });

        res.status(200).json({
            status: 'success',
            message: `User ${user.firstName} ${user.lastName} has been suspended.`,
            data: { reason }
        });

    } catch(error) {
        next(error);
    }
};

// UNSUSPEND USER
exports.unsuspendUser = async (req, res, next) => {
    try {
        const user = await User.findById(req.params.userId);
        if (!user) {
            return next(new AppError('User not found.', 404));
        }

        if (!user.isSuspended) {
            return next(new AppError('User is not suspended.', 400));
        }

        user.isSuspended = false;
        user.isActive = true;
        await user.save({ validateBeforeSave: false });

        res.status(200).json({
            status: 'success',
            message: `User ${user.firstName} ${user.lastName} has been unsuspended.`
        });
    
    } catch(error) {
        next(error);
    }
};

// FREEZE ACCOUNT
exports.freezeAccount = async (req, res, next) => {
    try {
        const { reason } = req.body;

        if (!reason) {
            return next(new AppError('Please provide a reason for freezing.', 400)); 
        }

        const account = await Account.findOne({ user: req.params.userId });
        if (!account) {
            return next(new AppError('Account not found.', 404));
        }

        if (account.isFrozen) {
            return next(new AppError('Account is already frozen.', 400));
        }

        account.isFrozen = true;
        account.isActive = false;
        account.frozenReason = reason;
        await account.save();

        res.status(200).json({
            status: 'success',
            message: 'Account has been frozen.',
            data: { reason }
        });

    } catch(error) {
        next(error);
    }
};

// UNFREEZE ACCOUNT
exports.unfreezeAccount = async (req, res, next) => {
    try {
        const account = await Account.findOne({ user: req.params.userId });
        if (!account) {
            return next(new AppError('Account not found.', 404));
        }

        if (!account.isFrozen) {
            return next(new AppError('Account is not frozen.', 400));
        }

        account.isFrozen = false;
        account.isActive = true;
        account.frozenReason = undefined;
        await account.save();

        res.status(200).json({
            status: 'success',
            message: 'Account has been unfrozen.'
        });

    } catch(error) {
        next(error);
    }
};

// APPROVE KYC
exports.approveKYC = async (req, res, next) => {
    try {
        const user = await User.findById(req.params.userId);
        if (!user) {
            return next(new AppError('User not found.', 404));
        }

        if (user.kyc.status === 'verified') {
            return next(new AppError('KYC already verified.', 400));
        }

        if (user.kyc.status !== 'pending') {
            return next(
                new AppError('No pending KYC submission found for this user.', 400)
            );
        }

        user.kyc.status = 'verified';
        user.kyc.reviewedAt = Date.now();
        await user.save({ validateBeforeSave: false });

        res.status(200).json({
            status: 'success',
            message: `KYC verified for ${user.firstName} ${user.lastName}.`
        });

    } catch(error) {
        next(error);
    }
};

// REJECT KYC
exports.rejectKYC = async (req, res, next) => {
    try {
        const { reason } = req.body;

        if (!reason) {
            return next(new AppError('Please provide a reason for rejection.', 400));
        }

        const user = await User.findById(req.params.userId);
        if (!user) {
            return next(new AppError('User not found.', 404));
        }

        if (user.kyc.status !== 'pending') {
            return next(
                new AppError('No pending KYC submission found for this user.', 400)
            );
        }

        user.kyc.status = 'rejected';
        user.kyc.reviewAt = Date.now();
        await user.save({ validateBeforeSave: false });

        res.status(200).json({
            status: 'success',
            message: `KYC rejected for ${user.firstName} ${user.lastName}.`,
            data: { reason }
        });

    } catch(error) {
        next(error);
    }
};

// SUBMIT KYC (User submits their own)
exports.submitKYC = async (req, res, next) => {
    try {
        const { documentType } = req.body;

        const validDocuments = [
            'passport',
            'national_id',
            'drivers_license',
            'voters_card'
        ];

        if (!documentType || !validDocuments.includes(documentType)) {
            return next(
                new AppError(
                    `Invalid document type. Valid types: ${validDocument.join(', ')}`,
                    400
                )
            );
        }

        if (!req.file) {
            return next(new AppError('Please upload a document image.', 400));
        }

        if (req.user.kyc.status === 'verified') {
            return next(new AppError('Your KYC is already verified.', 400));
        }

        if (req.user.kyc.status === 'pending') {
            return next(
                new AppError('Your KYC is already under review. Please wait.', 400)
            );
        }

        // Upload to cloudinary
        const result = await cloudinary.uploader.upload(req.file.path, {
            folder: 'VelociFi/KYC-Documents',
            resource_type: 'auto'
        });

        const user = await User.findByIdAndUpdate(
            req.user.id,
            {
                'kyc.status': 'pending',
                'kyc.documentType': documentType,
                'kyc.documentUrl': result.secure_url,
                'kyc.submittedAt': Date.now(),
            },
            { next: true }
        );

        res.status(200).json({
            status: 'success',
            message: 'KYC document submitted successfully. Review takes 1-2 business days.',
            data: {
                kyc: user.kyc
            },
        });

    } catch(error) {
        next(error);
    }
};

// GET ALL TRANSACTIONS (Admin)
exports.getAllTransactions = async (req, res, next) => {
    try {
        const {
            page = 1,
            limit = 20,
            type,
            status,
            currency,
            startDate,
            endDate,
            search,
            isFlagged
        } = req.query;

        const query = {};

        if (type) query.type = type;
        if (status) query.status = status;
        if (currency) query.currency = currency.toUpperCase();
        if (isFlagged !== undefined) query.isFlagged = isFlagged === 'true';

        if (startDate || endDate) {
            query.createdAt = {};
            if (startDate) query.createdAt.$gte = new Date(startDate);
            if (endDate) query.createdAt.$lte = new Date(endDate);
        }

        if (search) {
            query.$or = [
                { reference: { $regex: search, $0ptions: 'i' } },
                { description: { $regex: search, $0ptions: 'i' } },
                { 'sender.name': { $regex: search, $0ptions: 'i' } },
                { 'receiver.name': { $regex: search, $0ptions: 'i' } },
                { 'sender.accountNumber': { $regex: search, $0ptions: 'i' } },
                { 'receiver.accountNumber': { $regex: search, $0ptions: 'i' } },
            ];
        }

        const pageNum = parseInt(page);
        const limitNum = parseInt(limit);
        const skip = (pageNum - 1) * limitNum;

        const [transactions, total] = await Promise.all([
            Transaction.find(query)
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limitNum),
            Transaction.countDocuments(query),
        ]);

        res.status(200).json({
            status: 'success',
            results: transactions.length,
            pagination: {
                total,
                page: pageNum,
                pages: Math.ceil(total / limitNum),
                limit: limitNum
            },
            data: { transactions },
        });

    } catch(error) {
        next(error);
    }
};

// FLAG TRANSACTION
exports.flagTransaction = async (req, res, next) => {
    try {
        const { reason } = req.body;

        if (!reason) {
            return next(new AppError('Please provide a reason for flagging.', 400));
        }

        const transaction = await Transaction.findOne({
            reference: req.params.reference
        });

        if (!transaction) {
            return next(new AppError('Transaction not found.', 404));
        }

        if (transaction.isFlagged) {
            return next(new AppError('Transaction is already flagged.', 400));
        }

        transaction.isFlagged = true;
        transaction.flagReason = reason;
        await transaction.save();

        res.status(200).json({
            status: 'success',
            message: 'Transaction flagged successfully.',
            data: { reason }
        });

    } catch(error) {
        next(error);
    }
};

// REVERSE TRANSACTION
exports.reverseTransaction = async (req, res, next) => {
    try {
        const { reason } = req.body;

        if (!reason) {
            return next(new AppError('Please provide a reason for reversal.', 400));
        }

        const reference = req.params.reference;

        const originalTx = await Transaction.findOne({ reference });

        if (!originalTx) {
            return next(new AppError('Transaction not found.', 404));
        }

        if (originalTx.status.trim() !== 'completed') {
            return next(
                new AppError('Only completed transactions can be reversed.', 400)
            );
        }

        if (originalTx.isReversed) {
            return next(new AppError('Transaction has already been reversed.', 400));
        }

        if (originalTx.type !== 'transfer') {
            return next(
                new AppError('Only transfer transactions can be reversed.', 400)
            );
        }

        // Get accounts
        const senderAccount = await Account.findById(originalTx.sender.account);
        const receiverAccount = await Account.findById(originalTx.receiver.account);

        if (!senderAccount || !receiverAccount) {
            return next(new AppError('One or both accounts no longer exist.', 400));
        }

        // Find wallets
        const senderWallet = senderAccount.wallets.find(
            (w) => w.currency === originalTx.currency
        );
        const receiverWallet = receiverAccount.wallets.find(
            (w) => w.currency === originalTx.currency
        );

        if (!senderWallet || !receiverWallet) {
            return next(new AppError('Wallets not found for reversal.', 400));
        }

        // Check receiver has enough to reverse
        if (receiverWallet.balance < originalTx.amount) {
            return next(
                new AppError(
                    'Receiver has insufficient balance for reversal.',
                    400
                )
            );
        }

        // Snapshot balances before reversal
        const receiverBalanceBefore = receiverWallet.balance;
        const senderBalanceBefore = senderWallet.balance;

        // Reverse the transaction
        receiverWallet.balance = parseFloat(
            (receiverWallet.balance - originalTx.amount).toFixed(2)
        );
        senderWallet.balance = parseFloat(
            (senderWallet.balance + originalTx.amount + originalTx.fee).toFixed(2)
        );

        await senderAccount.save();
        await receiverAccount.save();

        // Create reversal transaction
        const reversalTx = await Transaction.create({
            type: 'reversal',
            status: 'completed',
            amount: originalTx.amount,
            currency: originalTx.currency,
            sender: originalTx.receiver,
            receiver: originalTx.sender,
            fee: 0,
            description: `Reversal of ${originalTx.reference} - ${reason}`,
            senderBalanceBefore: receiverBalanceBefore,
            senderBalanceAfter: receiverWallet.balance,
            receiverBalanceBefore: senderBalanceBefore,
            receiverBalanceAfter: senderWallet.balance,
            metadata: { ipAddress: req.ip }
        });

        // Mark original as reversed
        originalTx.isReversed = true;
        originalTx.reversalReference = reversalTx.reference;
        originalTx.status = 'reversal';
        await originalTx.save();

        res.status(200).json({
            status: 'success',
            message: 'Transaction reversed successfully',
            data: {
                originalReference: originalTx.reference,
                reversalReference: reversalTx.reference,
                amountReturned: originalTx.amount + originalTx.fee,
                currency: originalTx.currency
            },
        });

    } catch(error) {
        next(error);
    }
};

// UPDATE TRANSFER LIMITS
exports.updateTransferLimits = async (req, res, next) => {
    try {
        const { dailyTransfer, singleTransfer } = req.body;

        const account = await Account.findOne({ user: req.params.userId });
        if (!account) {
            return next(new AppError('Account not found.', 404));
        }

        if (dailyTransfer) account.limits.dailyTransfer = dailyTransfer;
        if (singleTransfer) account.limits.singleTransfer = singleTransfer;

        await account.save();

        res.status(200).json({
            status: 'success',
            message: 'Transfer limits updated successfully.',
            data: { limits: account.limits }
        });

    } catch(error) {
        next(error);
    }
};

exports.reactivateAccount = async (req, res, next) => {
  try {
    const user = await User.findById(req.params.userId);
    if (!user) {
      return next(new AppError('User not found.', 404));
    }

    if (user.isActive) {
      return next(new AppError('Account is already active.', 400));
    }

    // Set reactivatedAt timestamp — invalidates all old tokens
    await User.findByIdAndUpdate(
      req.params.userId,
      {
        $set: {
          isActive: true,
          reactivatedAt: Date.now(),
        },
      }
    );

    await Account.findOneAndUpdate(
      { user: req.params.userId },
      {
        $set: {
          isActive: true,
          isFrozen: false,
        },
        $unset: {
          frozenReason: '',
        },
      }
    );

    res.status(200).json({
      status: 'success',
      message: `Account for ${user.firstName} ${user.lastName} has been reactivated.`,
    });
  } catch (error) {
    next(error);
  }
};