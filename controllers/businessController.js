const User = require('../models/User');
const Account = require('../models/Account');
const Transaction = require('../models/Transaction');
const AppError = require('../middlewares/errorHandler');
const { sendTransactionAlert } = require('../services/emailService');
const { calculateTransferFee } = require('../services/exchangeService');
const cloudinary = require('../config/cloudinary');
const multer = require('multer');

// Multer config for logo upload
const upload = multer({ dest: 'uploads/' });
exports.uploadLogo = upload.single('logo');

// UPDATE BUSINESS PROFILE
exports.updateBusinessProfile = async (req, res, next) => {
    try {
        if (req.user.accountType !== 'business') {
            return next(
                new AppError('This feature is only available for business accounts.', 403)
            );
        }

        const allowedFields = [
            'name',
            'registrationNumber',
            'industry',
            'website',
            'address',
            'description'
        ];

        const businessUpdate = {};
        allowedFields.forEach((field) => {
            if (req.body[field]) {
                businessUpdate[`business.${field}`] = req.body[field];
            }
        });

        const user = await User.findByIdAndUpdate(
            req.user.id,
            { $set: businessUpdate },
            { new: true, runValidators: true }
        );

        res.status(200).json({
            status: 'success',
            message: 'Business profile updated successfully.',
            data: { business: user.business }
        });

    } catch(error) {
        next(error);
    }
};

// UPLOAD BUSINESS LOGO
exports.uploadBusinessLogo = async (req, res, next) => {
    try {
        if (req.user.accountType !== 'business') {
            return next(
                new AppError('This feature is only available for business accounts.', 403)
            );
        }

        if (!req.file) {
            return next(new AppError('Please upload an image file.', 400));
        }

        const result = await cloudinary.uploader.upload(req.file.path, {
            folder: 'VelociFi/Business-Logos',
            width: 400,
            height: 400,
            crop: 'fill'
        });

        await User.findByIdAndUpdate(req.user.id, {
            'business.logo': result.secure_url
        });

        res.status(200).json({
            status: 'success',
            message: 'Business logo upload successfully.',
            data: { logo: result.secure_url},
        });

    } catch(error) {
        next(error);
    }
};

// GET BUSINESS PROFILE
exports.getBusinessProfile = async (req, res, next) => {
    try {
        if (req.user.accountType !== 'business') {
            return next(
                new AppError('This feature is only available for business accounts.', 403)
            );
        }

        const user = await User.findById(req.user.id);
        const account = await Account.findOne({ user: req.user.id });

        res.status(200).json({
            status: 'success',
            data: {
                business: user.business,
                amount: {
                    accountNumber: account.accountNumber,
                    accountName: account.accountName,
                    wallets: account.wallets,
                    teamMembers: account.business.teamMembers,
                    subAccount: account.business.subAccounts
                },
            },
        });

    } catch(error) {
        next(error);
    }
};

// ADD TEAM MEMBER
exports.addTeamMember = async (req, res, next) => {
    try {
        if (req.user.accountType !== 'business') {
            return next(
                new AppError('This feature is only available for business accounts.', 403)
            );
        }

        const { identifier, role } = req.body;

        if (!identifier || !role) {
            return next(new AppError('Please provide identifier and role.', 400));
        }

        const validRoles = ['admin', 'member'];
        if (!validRoles.includes(role)) {
            return next(
                new AppError(`Invalid role. Valid roles are: ${validRoles.join(', ')}`, 400)
            );
        }

        // Find the user to add
        const memberUser = await User.findOne({
            $or: [{ email: identifier }, { phone: identifier }],
        });

        if (!memberUser) {
            return next(new AppError('No VelociFi user found with that identifier.', 404));
        }

        // Prevent adding self
        if (!memberUser._id.toString() === req.user.id) {
            return next(new AppError('You cannot add yourself as a team member.', 400));
        }

        const account = await Account.findOne({ user: req.user.id });

        // Check if already a team member
        const alreadyMember = account.business.teamMembers.find(
            (m) => m.user.toString() === memberUser._id.toString()
        );

        if (alreadyMember) {
            return next(new AppError('This user is already a team member.', 400));
        }

        // Add team member
        account.business.teamMembers.push({
            user: memberUser._id,
            role,
            addedAt: Date.now(),
        });

        await account.save();

        res.status(201).json({
            status: 'success',
            message: 'Team member added successfully.',
            data: {
                teamMember: {
                    user: memberUser._id,
                    name: `${memberUser.firstName} ${memberUser.lastName}`,
                    email: memberUser.email,
                    role
                },
            },
        });

    } catch(error) {
        next(error);
    }
};

// GET TEAM MEMBERS
exports.getTeamMembers = async (req, res, next) => {
    try {
        if (req.user.accountType !== 'business') {
            return next(
                new AppError('This feature is only available for business accounts.', 403)
            );
        }

        const account = await Account.findOne({
            user: req.user.id,
        }).populate('business.teamMembers.user', 'firstName lastName email phone avatar');
    
        res.status(200).json({
            status: 'success',
            results: account.business.teamMembers.length,
            data: {
                teamMembers: account.business.teamMembers
            },
        });

    } catch(error) {
        next(error);
    }
};

// REMOVE TEAM MEMBER
exports.removeTeamMember = async (req, res, next) => {
    try {
        if (req.user.accountType !== 'business') {
            return next(
                new AppError('This feature is only available for business accounts.', 403)
            );
        }

        const { userId } = req.params;

        const account = await Account.findOne({ user: req.user.id });

        const memberIndex = account.business.teamMembers.findIndex(
            (m) => m.user.toString() === userId
        );

        if (memberIndex === -1) {
            return next(new AppError('Team member not found.', 404));
        }

        account.business.teamMembers.splice(memberIndex, 1);
        await account.save();

        res.status(200).json({
            status: 'success',
            message: 'Team member removed successfully.',
        });

    } catch(error) {
        next(error);
    }
};

// BULK DISBURSEMENT
exports.bulkDisbursement = async (req, res, next) => {
    try {
        if (req.user.accountType !== 'business') {
            return next(
                new AppError('This feature is only available for business accounts', 403)
            );
        }

        const { recipients, currency, pin, description } = req.body;

        if (!recipients || !Array.isArray(recipients) || recipients.length === 0) {
            return next(new AppError('Please provide an array of recipients.', 400));
        }

        if (recipients.length > 50) {
            return next(new AppError('Maximum 50 recipients per bulk disbursement.', 400));
        }

        if (!currency || !pin) {
            return next(new AppError('Please provide currency and PIN.', 400));
        }

        // VERIFY PIN
        const user = await User.findById(req.user.id).select('+transactionPin');
        if (!user.transactionPin) {
            return next(new AppError('Please set a transaction PIN first.', 400));
        }

        const isPinCorrect = await user.compareTransactionPin(pin);
        if (!isPinCorrect) {
            return next(new AppError('Incorrect transaction PIN.', 401));
        }

        // Get sender account
        const senderAccount = await Account.findOne({ user: req.user.id });
        const senderWallet = senderAccount.wallets.find(
            (w) => w.currency === currency.toString().toUpperCase().trim()
        );

        if (!senderWallet) {
            return next(
                new AppError(`You do not have a ${currency.toUpperCase()} wallet.`, 400)
            );
        }

        // Validate all recipients and calculate total
        const validatedRecipients = [];
        let totalAmount = 0;
        let totalFees = 0;

        for (const recipient of recipients) {
            if (!recipient.identifier || !recipient.amount) {
                return next(
                    new AppError('Each recipient must have an identifier and amount.', 400)
                );
            }

            if (recipient.amount <= 0) {
                return next(new AppError('All amounts must be greater than zero.', 400));
            }

            // Add this — check single transfer limit per recipient
            if (parseFloat(recipient.amount) > senderAccount.limits.singleTransfer) {
                return next(
                    new AppError(
                        `Amount of ${currency.toUpperCase()} ${parseFloat(recipient.amount).toLocaleString()} for recipient ${recipient.identifier} exceeds your single transfer limit of ${senderAccount.limits.singleTransfer.toLocaleString()}.`,
                        400
                    )
                );
            }

            const recipientAccount = await Account.findByIdentifier(recipient.identifier);
            if (!recipientAccount) {
                return next(
                    new AppError(
                        `No account found for identifier: ${recipient.identifier}`,
                        404
                    )
                );
            }

            if (!recipientAccount.isActive || recipientAccount.isFrozen) {
                return next(
                    new AppError(
                        `Recipient account ${recipient.identifier} is unavailable or deactivated.`,
                        400
                    )
                );
            }


            // Check recipient has the currency wallet
            const recipientWallet = recipientAccount.wallets.find(
                (w) => w.currency === currency.toString().toUpperCase().trim()
            );

            if (!recipientWallet) {
                return next(
                    new AppError(
                        `Recipient ${recipient.identifier} does not have a ${currency.toUpperCase()} wallet`,
                        400
                    )
                );
            }

            const fee = calculateTransferFee(parseFloat(recipient.amount));
            totalAmount += parseFloat(recipient.amount);
            totalFees += fee;

            validatedRecipients.push({
                account: recipientAccount,
                wallet: recipientWallet,
                amount: parseFloat(recipient.amount),
                fee,
                note: recipient.note || description || 'Bulk disbursement'
            });
        }

        const grandTotal = totalAmount + totalFees;

        // Check daily limit covers entire bulk amount
        if (!senderAccount.checkDailyLimit(totalAmount)) {
            return next(
                new AppError(
                    `Total disbursement amount of ${currency.toUpperCase()} ${totalAmount.toLocaleString()} exceeds your remaining daily transfer limit.`,
                    400
                )
            );
        }

        // Check sufficient balance for everything
        if (senderWallet.balance < grandTotal) {
            return next(
                new AppError(
                    `Insufficient balance. Total needed: ${currency.toUpperCase()} ${grandTotal.toLocaleString()} (including fees of ${totalFees.toLocaleString()}) but you have ${senderWallet.balance.toLocaleString()}.`,
                    400
                )
            );
        }

        // Process all disbursements
        const results = [];
            const failedRecipients = [];

            for (const recipient of validatedRecipients) {
                try {
                    const totalDeduction = recipient.amount + recipient.fee;
                    const senderBalanceBefore = senderWallet.balance;
                    const recipientBalanceBefore = recipient.wallet.balance;

                    // Deduct from sender
                    senderWallet.balance = parseFloat(
                        (senderWallet.balance - totalDeduction).toFixed(2)
                    );

                    // Credit recipient
                    recipient.wallet.balance = parseFloat(
                        (recipient.wallet.balance + recipient.amount).toFixed(2)
                    );

                    await recipient.account.save();

                    // Create transaction
                    const transaction = await Transaction.create({
                        type: 'transfer',
                        status: 'completed',
                        amount: recipient.amount,
                        currency: currency.toUpperCase(),
                        sender: {
                            user: req.user.id,
                            account: senderAccount._id,
                            accountNumber: senderAccount.accountnumber,
                            name: senderAccount.accountName
                        },
                        receiver: {
                            user: recipient.account.user,
                            account: recipient.account._id,
                            accountNumber: recipient.account.accountNumber,
                            name: recipient.account.accountName
                        },
                        fee: recipient.fee,
                        feeBearer: 'sender',
                        senderBalanceBefore,
                        senderBalanceAfetr: senderWallet.balance,
                        receiverBalanceBefore: recipientBalanceBefore,
                        receiverBalanceAfter: recipient.wallet.balance,
                        description: recipient.note,
                        metadata: { ipAddress: req.ip }
                    });

                    // Notify recipient
                    const recipientUser = await User.findById(recipient.account.user);
                    if (recipientUser) {
                        await sendTransactionAlert(recipientUser, {
                            type: 'credit',
                            amount: recipient.amount,
                            currency: currency.toUpperCase(),
                            description: `Payment from ${senderAccount.accountName}`,
                            reference: transaction.reference,
                            createdAt: transaction.createdAt,
                            balanceAfter: recipient.wallet.balance
                        });
                    }

                    results.push({
                        accountNumber: recipient.account.accountNumber,
                        accountName: recipient.account.accountName,
                        amount: recipient.amount,
                        fee: recipient.fee,
                        reference: transaction.reference,
                        status: 'success'
                    });

                } catch(err) {
                    failedRecipients.push({
                        accountNumber: recipient.account.accountNumber,
                        amount: recipient.amount,
                        status: 'failed',
                        reason: err.message
                    });
                }
            }

            // Update daily used after all disbursements
            senderAccount.limits.dailyUsed += totalAmount;
            await senderAccount.save();

            // Notify sender
            await sendTransactionAlert(req.user, {
                type: 'debit',
                amount: grandTotal,
                currency: currency.toUpperCase(),
                description: `Bulk disbursement to ${results.length} recipients`,
                reference: `BULK-${Date.now()}`,
                createdAt: new Date(),
                balanceAfter: senderWallet.balance
            });

            res.status(200).json({
                status: 'success',
                message: `Bulk disbursement completed. ${results.length} successful, ${failedRecipients.length} failed.`,
                data: {
                    summary: {
                        totalRecipients: recipients.length,
                        successful: results.length,
                        failed: failedRecipients.length,
                        totalAmount,
                        totalFees,
                        grandTotal,
                        currency: currency.toUpperCase(),
                        senderBalanceAfter: senderWallet.balance
                    },
                    results,
                    failedRecipients
                },
            });

    } catch(error) {
        next(error);
    }
};

// CREATE SUB ACCOUNT
exports.createSubAccount = async (req, res, next) => {
    try {
        if (req.user.accountType !== 'business') {
            return next(
                new AppError('This feature is only available for business accounts.', 403)
            );
        }

        const { name, currency } = req.body;

        if (!name) {
            return next(new AppError('Please provide a name for the sub account.', 400));
        }

        const parentAccount = await Account.findOne({ user: req.user.id });

        // Limit sub accounts to 5
        if (parentAccount.business.subAccounts.length >= 5) {
            return next(new AppError('Maximum of 5 sub accounts allowed.', 400));
        }

        // Check duplicate name
        const existingSubAccounts = await Account.find({
            _id: { $in: parentAccount.business.subAccounts }
        });

        const nameExists = existingSubAccounts.some(
            (sub) => sub.accountName.toLowerCase() ===
            `${name} - ${parentAccount.accountName}`.toLowerCase()
        );

        if (nameExists) {
            return next(
                new AppError(`A sub account named "${name}" already exists.`, 400)
            );
        }

        const generateAccountNumber = require('../utils/generateAccountNumber');
        const subAccountNumber = await generateAccountNumber();

        // Create sub account
        const subAccount = await Account.create({
            user: req.user.id,
            accountNumber: subAccountNumber,
            accountName: `${name} - ${parentAccount.accountName}`,
            accountType: 'business',
            wallets: [
                { currency: currency || 'NGN', balance: 0 },
            ],
            defaultCurrency: currency || 'NGN',
        });

        // Link to parent
        parentAccount.business.subAccounts.push(subAccount._id);
        await parentAccount.save();

        res.status(201).json({
            status: 'success',
            message: 'Sub account created successfully.',
            data: {
                subAccount: {
                    id: subAccount._id,
                    accountNumber: subAccount.accountNumber,
                    accountName: subAccount.accountName,
                    wallets: subAccount.wallets
                },
            },
        });

    } catch(error) {
        next(error);
    }
};

// GET SUB ACCOUNTS
exports.getSubAccounts = async (req, res, next) => {
    try {
        if (req.user.accountType !== 'business') {
            return next(
                new AppError('This feature is only available fro business accounts.', 403)
            );
        }

        const account = await Account.findOne({
            user: req.user.id,
        }).populate('business.subAccounts');
    
        res.status(200).json({
            status: 'success',
            results: account.business.subAccounts.length,
            data: {
                subAccounts: account.business.subAccounts
            },
        });

    } catch(error) {
        next(error);
    }
};

exports.deleteSubAccount = async (req, res, next) => {
  try {
    if (req.user.accountType !== 'business') {
      return next(
        new AppError('This feature is only available for business accounts.', 403)
      );
    }

    const { subAccountId } = req.params;

    const parentAccount = await Account.findOne({ user: req.user.id });

    const exists = parentAccount.business.subAccounts.find(
      (id) => id.toString() === subAccountId
    );

    if (!exists) {
      return next(new AppError('Sub account not found.', 404));
    }

    // Delete sub account — pre hook handles removing from parent
    await Account.findOneAndDelete({ _id: subAccountId });

    res.status(200).json({
      status: 'success',
      message: 'Sub account deleted successfully.',
    });
  } catch (error) {
    next(error);
  }
};

// GENERATE INVOICE
exports.generateInvoice = async (req, res, next) => {
    try {
        if (req.user.accountType !== 'business') {
            return next(
                new AppError('This feature is only available for business accounts.', 403)
            );
        }

        const {
            clientName,
            clientEmail,
            items,
            currency,
            dueDate,
            notes
        } = req.body;

        if (!clientName || !clientEmail || !items || !Array.isArray(items) || items.length === 0) {
            return next(
                new AppError('Please provide clientName, clientEmail and items.', 400)
            );
        }

        // Calculate totals
        const invoiceItems = items.map((item) => {
            if (!item.description || !item.quantity || !item.unitPrice) {
                throw new AppError('Each item must have description, quantity and unitPrice.', 400);
            }
            return {
                description: item.description,
                quantity: parseFloat(item.quantity),
                unitPrice: parseFloat(item.unitPrice),
                total: parseFloat(item.quantity) * parseFloat(item.unitPrice)
            };
        });

        const subtotal = invoiceItems.reduce((sum, item) => sum + item.total, 0);
        const tax = subtotal * 0.075; // 7.5% VAT
        const total = subtotal + tax;

        const invoice = {
            invoiceNumber: `INV-${Date.now()}`,
            issueDate: new Date(),
            dueDate: dueDate ? new Date(dueDate) : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
            business: {
                name: req.user.business?.name || req.user.firstName,
                email: req.user.email
            },
            client: {
                name: clientName,
                email: clientEmail
            },
            items: invoiceItems,
            currency: currency || 'NGN',
            subtotal,
            tax,
            total,
            notes,
            status: 'unpaid'
        };

        res.status(201).json({
            status: 'success',
            message: 'Invoice generated successfully.',
            data: { invoice }
        });

    } catch(error) {
        next(error);
    }
};