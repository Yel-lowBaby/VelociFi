const Account = require('../models/Account');
const User = require('../models/User');
const Transaction = require('../models/Transaction');
const AppError = require('../middlewares/errorHandler');
const { calculateTransferFee } = require('../services/exchangeService');
const { sendTransactionAlert } = require('../services/emailService');

// LOOKUP RECIPIENT
exports.lookupRecipient = async (req, res, next) => {
    try {
        const { identifier } = req.params;

        const account = await Account.findByIdentifier(identifier);

        if (!account) {
            return next(new AppError('No VelociFi account found with that identifier.', 404));
        }

        // Prevent looking up own account
        if (account.user.toString() === req.user.id) {
            return next(new AppError('You cannot transfer to yourself.', 400));
        }

        res.status(200).json({
            status: 'success',
            data: {
                recipient: {
                    accountNumber: account.accountNumber,
                    accountName: account.accountName,
                    accountType: account.accountType
                },
            },
        });

    } catch(error) {
        next(error);
    }
};

// PREVIEW TRANSFER
exports.previewTransfer = async (req, res, next) => {
    try {
        const { identifier, amount, currency } = req.body;

        if (!identifier || !amount || !currency) {
            return next(
                new AppError('Please provide identifier, amount and currency.', 400)
            );
        }

        if (amount <= 0) {
            return next(new AppError('Amount must be greater than zero.', 400));
        }

        // Find Recipient
        const recipientAccount = await Account.findByIdentifier(identifier);
        if (!recipientAccount) {
            return next(new AppError('No VelociFi account found with that identifier.', 404));
        }

        // Prevent transfer to self
        if (recipientAccount.user.toString() === req.user.id) {
            return next(new AppError('You cannot transfer to yourself.', 400));
        }

        // Get sender account
        const senderAccount = await Account.findOne({ user: req.user.id });

        // Check sender wallet exists
        const senderWallet = senderAccount.wallets.find(
            (w) => w.currency === currency.toString().toUpperCase().trim()
        );

        if (!senderWallet) {
            return next(
                new AppError(`You do not have a ${currency.toUpperCase()} wallet.`, 400)
            );
        }

        // Calculate fee
        const fee = calculateTransferFee(parseFloat(amount));
        const totalDeduction = parseFloat(amount) + fee;

        res.status(200).json({
            status: 'success',
            data: {
                preview: {
                    recipient: {
                        accountNumber: recipientAccount.accountNumber,
                        accountName: recipientAccount.accountName
                    },

                    amount: parseFloat(amount),
                    fee,
                    totalDeduction,
                    currency: currency.toUpperCase(),
                    senderBalance: senderWallet.balance,
                    sufficientBalance: senderWallet.balance >= totalDeduction
                },
            },
        });

    } catch(error) {
        next(error);
    }
};

// INTERNAL TRANSFER
exports.internalTransfer = async (req, res, next) => {
  let senderModified = false;
  let recipientModified = false;
  let originalSenderBalance = null;
  let originalRecipientBalance = null;
  let senderAccount = null;
  let recipientAccount = null;
  let senderWallet = null;
  let recipientWallet = null;

  try {
    const { identifier, amount, currency, pin, description } = req.body;

    if (!identifier || !amount || !currency || !pin) {
      return next(
        new AppError('Please provide identifier, amount, currency and PIN.', 400)
      );
    }

    if (amount <= 0) {
      return next(new AppError('Amount must be greater than zero.', 400));
    }

    // Verify PIN
    const user = await User.findById(req.user.id).select('+transactionPin');
    if (!user.transactionPin) {
      return next(
        new AppError('Please set a transaction PIN before making transfers.', 400)
      );
    }

    const isPinCorrect = await user.compareTransactionPin(pin);
    if (!isPinCorrect) {
      return next(new AppError('Incorrect transaction PIN.', 401));
    }

    // Find recipient
    const recipientAccountDoc = await Account.findByIdentifier(identifier);
    if (!recipientAccountDoc) {
      return next(
        new AppError('No VelociFi account found with that identifier.', 404)
      );
    }

    // Fetch recipient user separately
    const recipientUser = await User.findById(recipientAccountDoc.user);
    if (!recipientUser) {
      return next(new AppError('Recipient account is unavailable.', 400));
    }

    // Prevent transfer to self
    if (recipientAccountDoc.user.toString() === req.user.id.toString()) {
      return next(new AppError('You cannot transfer to yourself.', 400));
    }

    // Check recipient account is active and not frozen
    if (!recipientAccountDoc.isActive || recipientAccountDoc.isFrozen) {
      return next(new AppError('Recipient account is unavailable or deactivated.', 400));
    }

    // Get sender account
    senderAccount = await Account.findOne({ user: req.user.id });
    recipientAccount = recipientAccountDoc;

    // Check sender wallet
    senderWallet = senderAccount.wallets.find(
      (w) => w.currency === currency.toString().toUpperCase().trim()
    );

    if (!senderWallet) {
      return next(
        new AppError(`You do not have a ${currency.toUpperCase()} wallet.`, 400)
      );
    }

    // Check recipient wallet
    recipientWallet = recipientAccount.wallets.find(
      (w) => w.currency === currency.toString().toUpperCase().trim()
    );

    if (!recipientWallet) {
      return next(
        new AppError(
          `Recipient does not have a ${currency.toUpperCase()} wallet.`,
          400
        )
      );
    }

    // Calculate fee
    const fee = calculateTransferFee(parseFloat(amount));
    const totalDeduction = parseFloat(amount) + fee;

    // Check sufficient balance
    if (senderWallet.balance < totalDeduction) {
      return next(
        new AppError(
          `Insufficient balance. You need ${currency.toUpperCase()} ${totalDeduction.toLocaleString()} (including fee of ${fee.toLocaleString()}) but have ${senderWallet.balance.toLocaleString()}.`,
          400
        )
      );
    }

    // Check daily limit
    if (!senderAccount.checkDailyLimit(parseFloat(amount))) {
      return next(
        new AppError('Daily transfer limit exceeded. Limit resets at midnight.', 400)
      );
    }

    // Check single transfer limit
    if (parseFloat(amount) > senderAccount.limits.singleTransfer) {
      return next(
        new AppError(
          `Amount exceeds single transfer limit of ${senderAccount.limits.singleTransfer.toLocaleString()}.`,
          400
        )
      );
    }

    // Snapshot balances before any changes
    originalSenderBalance = senderWallet.balance;
    originalRecipientBalance = recipientWallet.balance;

    // Deduct from sender
    senderWallet.balance = parseFloat(
      (senderWallet.balance - totalDeduction).toFixed(2)
    );
    senderAccount.limits.dailyUsed += parseFloat(amount);
    await senderAccount.save();
    senderModified = true;

    // Credit recipient
    recipientWallet.balance = parseFloat(
      (recipientWallet.balance + parseFloat(amount)).toFixed(2)
    );
    await recipientAccount.save();
    recipientModified = true;

    // Create transaction record
    const transaction = await Transaction.create({
      type: 'transfer',
      status: 'completed',
      amount: parseFloat(amount),
      currency: currency.toUpperCase(),
      sender: {
        user: req.user.id,
        account: senderAccount._id,
        accountNumber: senderAccount.accountNumber,
        name: senderAccount.accountName,
      },
      receiver: {
        user: recipientUser._id,
        account: recipientAccount._id,
        accountNumber: recipientAccount.accountNumber,
        name: recipientAccount.accountName,
      },
      fee,
      feeBearer: 'sender',
      senderBalanceBefore: originalSenderBalance,
      senderBalanceAfter: senderWallet.balance,
      receiverBalanceBefore: originalRecipientBalance,
      receiverBalanceAfter: recipientWallet.balance,
      description: description || `Transfer to ${recipientAccount.accountName}`,
      metadata: { ipAddress: req.ip },
    });

    // Notify sender
    await sendTransactionAlert(req.user, {
      type: 'debit',
      amount: totalDeduction,
      currency: currency.toUpperCase(),
      description: transaction.description,
      reference: transaction.reference,
      createdAt: transaction.createdAt,
      balanceAfter: senderWallet.balance,
    });

    // Notify recipient
    await sendTransactionAlert(recipientUser, {
      type: 'credit',
      amount: parseFloat(amount),
      currency: currency.toUpperCase(),
      description: `Transfer from ${senderAccount.accountName}`,
      reference: transaction.reference,
      createdAt: transaction.createdAt,
      balanceAfter: recipientWallet.balance,
    });

    res.status(200).json({
      status: 'success',
      message: 'Transfer successful.',
      data: {
        transaction: {
          reference: transaction.reference,
          amount: parseFloat(amount),
          fee,
          totalDeducted: totalDeduction,
          currency: currency.toUpperCase(),
          recipient: {
            accountNumber: recipientAccount.accountNumber,
            accountName: recipientAccount.accountName,
          },
          senderBalanceAfter: senderWallet.balance,
        },
      },
    });
  } catch (error) {
    // Rollback if transfer failed midway
    try {
      if (senderModified && senderAccount && senderWallet) {
        senderWallet.balance = originalSenderBalance;
        senderAccount.limits.dailyUsed -= parseFloat(req.body.amount || 0);
        await senderAccount.save();
      }
      if (recipientModified && recipientAccount && recipientWallet) {
        recipientWallet.balance = originalRecipientBalance;
        await recipientAccount.save();
      }
    } catch (rollbackError) {
      console.error('Rollback failed:', rollbackError.message);
    }
    next(error);
  }
};

// ADD BENEFICIARY
exports.addBeneficiary = async (req, res, next) => {
    try {
        const { identifier, nickname } = req.body;

        if (!identifier) {
            return next(new AppError('Please provide an account identifier.', 400));
        }

        // Find recipient account
        const recipientAccount = await Account.findByIdentifier(identifier);
        if (!recipientAccount) {
            return next(new AppError('No VelociFi account found with that identifier.', 404));
        }

        // Prevent adding self
        if (recipientAccount.user.toString() === req.user.id) {
            return next(new AppError('You cannot add yourself as a beneficiary.', 400));
        }

        const senderAccount = await Account.findOne({ user: req.user.id });

        // Check if already a beneficiary
        const alreadyExists = senderAccount.beneficiaries.find(
            (b) => b.accountNumber === recipientAccount.accountNumber
        );

        if (alreadyExists) {
            return next(new AppError('This account is already in your beneficiaries.', 400));
        }

        // Add Beneficiary
        senderAccount.beneficiaries.push({
            nickname: nickname || recipientAccount.accountName,
            accountNumber: recipientAccount.accountNumber,
            accountName: recipientAccount.accountName,
            user: recipientAccount.user
        });

        await senderAccount.save();

        res.status(201).json({
            status: 'success',
            message: 'Beneficiary added successfully.',
            data: {
                beneficiary: {
                    nickname: nickname || recipeintAccount.accountName,
                    accountNumber: recipientAccount.accountNumber,
                    accountName: recipientAccount.accountName,
                },
            },
        });

    } catch(error) {
        next(error);
    }
};

// GET BENEFICIARIES
exports.getBeneficiaries = async (req, res, next) => {
    try {
        const account = await Account.findOne({ user: req.user.id });

        res.status(200).json({
            status: 'success',
            results: account.beneficiaries.length,
            data: {
                beneficiaries: account.beneficiaries
            },
        });

    } catch(error) {
        next(error);
    }
};

// REMOVE BENEFICIARY
exports.removeBeneficiary = async (req, res, next) => {
    try {
        const { accountNumber } = req.params;

        const account = await Account.findOne({ user: req.user.id });

        const beneficiaryIndex = account.beneficiaries.findIndex(
            (b) => b.accountNumber === accountNumber
        );

        if (beneficiaryIndex === -1) {
            return next(new AppError('Beneficiary not found.', 404));
        }

        account.beneficiaries.splice(beneficiaryIndex, 1);
        await account.save();

        res.status(200).json({
            status: 'success',
            message: 'Beneficiary removed successfully.'
        });

    } catch(error) {
        next(error);
    }
};

// GET TRANSACTION HISTORY
exports.getTransactionHistory = async (req, res, next) => {
    try {
        const {
            page = 1,
            limit = 10,
            type,
            status,
            currency,
            startDate,
            endDate,
            search
        } = req.query;

        // Build query
        const query = {
            $or: [
                { 'sender.user': req.user.id },
                { 'receiver.user': req.user.id },
            ],
        };

        // Filters
        if (type) query.type = type;
        if (status) query.status = status;
        if (currency) query.currency = currency.toUpperCase();

        // Data range
        if (startDate || endDate) {
            query.createdAt = {};
            if (startDate) query.createdAt.$gte = new Date(startDate);
            if (endDate) query.createdAt.$lte = new Date(endDate);
        }

        // Search by reference or description
        if (search) {
            query.$and = [
                {
                    $or: [
                        { reference: { $regex: search, $options: 'i' } },
                        { description: { $regex: search, $options: 'i '} },
                    ],
                },
            ];
        }

        // Pagination
        const pageNum = parseInt(page);
        const limitNum = parseInt(limit);
        const skip = (pageNum - 1) * limitNum;

        const [transactions, total] = await Promise.all([
            Transaction.find(query)
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limitNum),
            Transaction.countDocuments(query)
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
            data: { transactions }
        });

    } catch(error) {
        next(error);
    }
}

// GET SINGLE TRANSACTION
exports.getTransaction = async (req, res, next) => {
    try {
        const transaction = await Transaction.findOne({
            reference: req.params.reference,
            $or: [
                { 'sender.user': req.user.id },
                { 'receiver.user': req.user.id },
            ],
        });

        if (!transaction) {
            return next(new AppError('Transaction not found.', 404));
        }

        res.status(200).json({
            status: 'success',
            data: { transaction },
        });

    } catch(error) {
        next(error);
    }
};