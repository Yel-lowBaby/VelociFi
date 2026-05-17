const User = require('../models/User');
const Account = require('../models/Account');
const AppError = require('../middlewares/errorHandler');
const cloudinary = require('../config/cloudinary');
const { sendAliasChangeNotification } = require('../services/emailService')

// Helper: Filter Allowed Fields
const filterObj = (obj, ...allowedFields) => {
    const newObj = {};
    Object.keys(obj).forEach((key) => {
        if (allowedFields.includes(key)) {
            newObj[key] = obj[key];
        }
    });
    return newObj;
};

// GET MY PROFILE
exports.getMyProfile = async ( req, res, next) => {
    try {
        const user = await User.findById(req.user.id);
        const account = await Account.findOne({ user: req.user.id });

        res.status(200).json({
            status: 'success',
            data: {
                user,
                account: {
                    accountNumber: account.accountNumber,
                    accountName: account.accountName,
                    accountType: account.accountType,
                    wallets: account.wallets,
                    defaultCurrency: account.defaultCurrency,
                    aliases: account.aliases,
                    limits: account.limits,
                    isActive: account.isActive,
                    isFrozen: account.isFrozen
                },
            },
        });
     } catch (error) {
            next(error)
        }
    };

    // UPDATE MY PROFILE
    exports.updateMyProfile = async (req, res, next) => {
        try {
            // Prevent password updates through this route
            if (req.body.password || req.body.passwordConfirm) {
                return next(
                    new AppError('This route is not for password updates. Please use /change-password.', 400)
                );
            }

            // Only allow specific fields to be updated
            const filteredBody = filterObj(
                req.body,
                'firstName',
                'lastName',
                'phone',
                'email',
                'dateOfBirth',
                'address'
            );

            // Track what contact details changed for alias sync
            const emailChanged = filteredBody.email && filteredBody.email !== req.user.email;
            const phoneChanged = filteredBody.phone && filteredBody.phone !== req.user.phone;

            const oldEmail = req.user.email;
            const oldPhone = req.user.phone;

            // Update user
            const updatedUser = await User.findByIdAndUpdate(
                req.user.id,
                filteredBody,
                { new: true, runValidators: true }
            );

            // Sync aliases if contact details changed
            if (emailChanged || phoneChanged) {
                const aliasUpdate = {};
                if (emailChanged) aliasUpdate['aliases.email'] = filteredBody.email;
                if (phoneChanged) aliasUpdate['aliases.phone'] = filteredBody.phone;

            // Update aliases immediately
            await Account.findOneAndUpdate(
                { user: req.user.id },
                { $set: aliasUpdate }
            );

            // Set old alias freeze for 10 minutes
            if (emailChanged) {
                setTimeout(async () => {
                    // Old alias already replaced - this is just the grace window
                    // Any in-flight transfers using old alias complete within this window
                    console.log(`Alias grace window expired for ${oldEmail}`);
                }, 10 * 60 * 1000);

                // Send notifications
                await sendAliasChangeNotification(
                    oldEmail,
                    filteredBody.email,
                    updatedUser.firstName
                );
            }

            if (phoneChanged) {
                await Account.findOneAndUpdate(
                    { user: req.user.id },
                    { $set: { 'aliases.phone': filteredBody.phone } }
                );
            }
        }

        res.status(200).json({
            status: 'success',
            message: 'Profile updated successfully',
            data: { user: updatedUser },
        });
    } catch (error) {
        next(error);
    }
};

// CHANGE PASSWORD
exports.changePassword = async (req, res, next) => {
    try {
        const { currentPassword, newPassword } = req.body;

        if (!currentPassword || !newPassword) {
            return next(
                new AppError('Please provide current password and new password.', 400)
            );
        }

        if (newPassword.length < 8) {
            return next(
                new AppError('New password must be at least 8 characters.', 400)
            );
        }

        if (currentPassword === newPassword) {
            return next(
                new AppError('New password must be different from current password.', 400)
            );
        }

        // Explicitly fetch user with password
        const user = await User.findById(req.user.id).select('+password');
        if (!user) {
            return next(new AppError('User not found.', 404))
        }

        // Verify current password
        const isCorrect = await user.comparePassword(currentPassword);
        if (!isCorrect) {
            return next(
                new AppError('Current password is incorrect.', 401)
            );
        }

        // Update password
        user.password = newPassword;
        await user.save();

        res.status(200).json({
            status: "success",
            message: 'Password changed successfully. Please log in again with your new password.'
        });
        
    } catch(error) {
        next(error);
    }
};

// SET TRANSACTION PIN
exports.setTransactionPin = async (req, res, next) => {
    try {
        const { pin, password } = req.body;

        if (!pin || !password) {
            return next(
                new AppError('Please provide your password and desired PIN.', 400)
            );
        }

        if (pin.length !== 4 || !/^\d{4}$/.test(pin)) {
            return next(new AppError('Trasnsaction PIN must be exactly 4 digits.', 400));
        }

        // Verify password before setting PIN
        const user = await User.findById(req.user.id).select('+password');
        const isCorrect = await user.comparePassword(password);
        if (!isCorrect) {
            return next(new AppError('Incorrect password.', 401));
        }

        user.transactionPin = pin;
        await user.save();

        res.status(200).json({
            status: 'Success',
            message: 'Transaction PIN set sucessfully.'
        });
    } catch(error) {
        next(error);
    }
};

// UPLOAD AVATAR
exports.uploadAvatar = async (req, res, next) => {
    try {
        if (!req.file) {
            return next(new AppError('Please upload an image file.', 400));
        }

        // Upload to cloudinary
        const result = await cloudinary.uploader.upload(req.file.path, {
            folder: 'VelociFi/Avatars',
            width: 300,
            height: 300,
            crop: 'fill',
            gravity: 'face'
        });

        // Update user avatar
        await User.findByIdAndUpdate(req.user.id, {
            avatar: result.secure_url
    });

    res.status(200).json({
        status: 'success',
        message: 'Avatar uploaded successfully.',
        data: { avatar: result.secure_url }
    });

    } catch(error) {
        next(error);
    }
};

// SET DEFAULT CURRENCY
exports.setDefaultCurrency = async (req, res, next) => {
    try {
        const { currency } = req.body;

        const supportedCurrencies = ['NGN', 'USD', 'EUR', 'GBP', 'KES', 'GHS', 'ZAR', 'CAD'];

        if (!supportedCurrencies.includes(currency.toUpperCase())) {
            return next(
                new AppError(
                    `Currency not supported. Supported currencies: ${supportedCurrencies.join(', ')}`, 400
                )
            );
        }

        const account = await Account.findOne({ user: req.user.id });

        // Check if wallet exists for this currency
        const walletExists = account.getWallet(currency);
        if (!walletExists) {
            return next(
                new AppError(
                    `You do not have a ${currency.toUpperCase()} wallet. Please create one first.`, 400
                )
            );
        }

        account.defaultCurrency = currency.toUpperCase();
        await account.save();

        res.status(200).json({
            status: 'success',
            message: `Default currency set to ${currency.toUpperCase()}`,
        });
    } catch(error) {
        next(error);
    }
};

// SET PASSWORD TAG
exports.setTransferTag = async (req, res, next) => {
    try {
        const { tag } = req.body;

        if (!tag) {
            return next(new AppError('Please provide a transfer tag.', 400));
        }

        // Check tag format
        if (!/^[a-zA-Z0-9_]{3,20}$/.test(tag)) {
            return next(
                new AppError(
                    'Tag must be 3-20 chatacters and can only contain letters, numbers and underscores.', 400
                )
            );
        }

        // Check if tag is already taken
        const existingTag = await Account.findOne({
            'aliases.tag': tag.toLowerCase(),
        });

        if (existingTag) {
            return next(new AppError('This transfer tag is already taken.', 400));
        }

        await Account.findOneAndUpdate(
            { user: req.user.id },
            { $set: { 'aliases.tag': tag.toLowerCase() } }
        );

        res.status(200).json({
            status: 'success',
            message: `Transfer tag @${tag.toLowerCase()} set successfully.`,
        });

    } catch(error) {
        next(error);
    }
};

// GET ACCOUNT DETAILS
exports.getAccountDetails = async (req, res, next) => {
    try {
        const account = await Account.findOne({ user: req.user.id });

        if (!account) {
            return next(new AppError('Account not found.', 404));
        }

        res.status(200).json({
            status: 'success',
            data: { account }
        });

    } catch(error) {
        next(error);
    }
};

// ADD WALLET
exports.addWallet = async (req, res, next) => {
    try {
        const { currency } = req.body;

        const supportedCurrencies = ['NGN', 'USD', 'EUR', "GBP", 'KES', 'GHS', 'ZAR', 'CAD'];

        if (!supportedCurrencies.includes(currency.toUpperCase())) {
            return next(
                new AppError(
                    `Currency not supported. Supported currencies: ${supportedCurrencies.join(', ')}`, 400
                )
            );
        }

        const account = await Account.findOne({ user: req.user.id });

        // Check if wallet already exists
        const walletExists = account.wallets.find(
            (w) => w.currency.toUpperCase() === currency.toUpperCase()
        );

        if (walletExists) {
            return next(
                new AppError(
                    `You already have a ${currency.toUpperCase()} wallet`, 400
                )
            );
        }

        // Add new wallet
        account.wallets.push({
            currency: currency.toUpperCase(),
            balance: 0,
            ledgerBalance: 0,
            isActive: true
        });

        await account.save();

        const newWallet = account.getWallet(currency.toUpperCase());

        res.status(201).json({
            status: 'success',
            message: `${currency.toUpperCase()} wallet created successfully.`, 
            data: {
                wallet: newWallet,
                allWallets: account.wallets
            },
        });

    } catch(error) {
        next(error);
    }
};

// DEACTIVATE ACCOUNT
exports.deactivateAccount = async (req, res, next) => {
  try {
    const { password } = req.body;

    if (!password) {
      return next(
        new AppError('Please provide your password to deactivate your account.', 400)
      );
    }

    // Get user with password
    const user = await User.findById(req.user.id).select('+password');
    const isCorrect = await user.comparePassword(password);

    if (!isCorrect) {
      return next(new AppError('Incorrect password.', 401));
    }

    // Deactivate User document
    await User.findByIdAndUpdate(req.user.id, {
      $set: { isActive: false },
      $unset: { refreshToken: '' },
    });

    // Deactivate Account document
    await Account.findOneAndUpdate(
      { user: req.user.id },
      { 
        $set: {
            isActive: false,
            isFrozen: true,
            frozenReason: 'Account deactivated by user',
        }
      }
    );

    res.status(200).json({
      status: 'success',
      message: 'Account deactivated successfully.',
    });
  } catch (error) {
    next(error);
  }
};