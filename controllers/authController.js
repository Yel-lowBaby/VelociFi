const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Account = require('../models/Account');
const AppError = require('../middlewares/errorHandler');
const generateAccountNumber = require('../utils/generateAccountNumber');

const {
  sendVerificationEmail,
  sendPasswordResetEmail,
} = require('../services/emailService');

// Helper: Generate Tokens
const generateAccessToken = (userId) => {
  return jwt.sign({ userId }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN,
  });
};

const generateRefreshToken = (userId) => {
  return jwt.sign({ userId }, process.env.JWT_REFRESH_SECRET, {
    expiresIn: process.env.JWT_REFRESH_EXPIRES_IN,
  });
};

// Helper: Send Tokens Response
const sendTokenResponse = async (user, statusCode, res) => {
  const accessToken = generateAccessToken(user._id);
  const refreshToken = generateRefreshToken(user._id);

  // Save refresh token to database
  user.refreshToken = refreshToken;
  user.lastLogin = Date.now();
  await user.save({ validateBeforeSave: false });

  res.status(statusCode).json({
    status: 'success',
    accessToken,
    refreshToken,
    data: {
      user: {
        id: user._id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        phone: user.phone,
        role: user.role,
        accountType: user.accountType,
        isEmailVerified: user.isEmailVerified,
        kyc: user.kyc,
      },
    },
  });
};

// REGISTER
exports.register = async (req, res, next) => {
  let createdUser = null;
  let createdAccount = null;

  try {
    const {
      firstName,
      lastName,
      email,
      phone,
      password,
      accountType,
      business,
    } = req.body;

    // Check if email already exists
    const existingEmail = await User.findOne({ email });
    if (existingEmail) {
      return next(new AppError('Email already registered', 400));
    }

    // Check if phone already exists
    const existingPhone = await User.findOne({ phone });
    if (existingPhone) {
      return next(new AppError('Phone number already registered', 400));
    }

    // Create user
    createdUser = await User.create({
      firstName,
      lastName,
      email,
      phone,
      password,
      accountType: accountType || 'personal',
      role: accountType === 'business' ? 'business' : 'individual',
      business: accountType === 'business' ? business : undefined,
    });

    // Generate account number
    const accountNumber = await generateAccountNumber();

    // Create account
    createdAccount = await Account.create({
      user: createdUser.id,
      accountNumber,
      accountName: `${createdUser.firstName} ${createdUser.lastName}`,
      accountType: accountType || 'personal',
      wallets: [
        { currency: 'NGN', balance: 0 },
        { currency: 'USD', balance: 0 },
      ],
      defaultCurrency: 'NGN',
      aliases: {
        phone: createdUser.phone,
        email: createdUser.email,
      },

      // Set limits based on account type
      limits: {
        dailyTransfer: accountType === 'business' ? 50000000 : 1000000,
        singleTransfer: accountType === 'business' ? 5000000 : 100000,
        dailyUsed: 0,
      },
    });

    // Generate email verification token
    const verificationToken = createdUser.generateEmailVerificationToken();
    await createdUser.save({ validateBeforeSave: false });

    // Send welcome email
    await sendVerificationEmail(
      {
        firstName: createdUser.firstName,
        lastName: createdUser.lastName,
        email: createdUser.email,
        accountNumber: createdAccount.accountNumber,
      },
      verificationToken
    );

    res.status(201).json({
      status: 'success',
      message: 'Registration successful. Please verify your email to activate your account.',
      data: {
        user: {
          id: createdUser.id,
          firstName: createdUser.firstName,
          lastName: createdUser.lastName,
          email: createdUser.email,
          phone: createdUser.phone,
          accountNumber: createdAccount.accountNumber,
          accountType: createdUser.accountType,
        },

        // Remove this in production
        ...(process.env.NODE_ENV === 'development' && {
          verificationToken,
        }),
      },
    });
  } catch (error) {
    // Clean up if partial creation happened
    if (createdAccount) {
      await Account.findByIdAndDelete(createdAccount.id);
    }
    if (createdUser) {
      await User.findByIdAndDelete(createdUser.id);
    }
    next(error);
  }
};

// VERIFY EMAIL
exports.verifyEmail = async (req, res, next) => {
  try {
    const hashedToken = crypto
      .createHash('sha256')
      .update(req.params.token)
      .digest('hex');

    const user = await User.findOne({
      emailVerificationToken: hashedToken,
      emailVerificationExpires: { $gt: Date.now() },
    });

    if (!user) {
      return next(new AppError('Invalid or expired verification token', 400));
    }

    user.isEmailVerified = true;
    user.emailVerificationToken = undefined;
    user.emailVerificationExpires = undefined;
    await user.save({ validateBeforeSave: false });

    res.status(200).json({
      status: 'success',
      message: 'Email verified successfully. You can now log in.',
    });
  } catch (error) {
    next(error);
  }
};

// RESEND VERIFICATION EMAIL
exports.resendVerificationEmail = async (req, res, next) => {
  try {
    const { email } = req.body;

    if (!email) {
      return next(new AppError('Please provide your email address.', 400));
    }

    const user = await User.findOne({ email });
    if (!user) {
      return next(new AppError('No account found with that email.', 404));
    }

    if (user.isEmailVerified) {
      return next(new AppError('Email is already verified.', 400));
    }

    const verificationToken = user.generateEmailVerificationToken();
    await user.save({ validateBeforeSave: false });

    await sendVerificationEmail(
      {
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        accountNumber: 'Check your original email'
      },
      verificationToken
    );

    res.status(200).json({
      status: 'success',
      message: 'Verification email resent successfully.',
      ...(process.env.NODE_ENV === 'development' && { verificationToken })
    });

  } catch(error) {
    next(error);
  }
};

// LOGIN
exports.login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    // Check email and password provided
    if (!email || !password) {
      return next(new AppError('Please provide email and password', 400));
    }

    // Find user and include password
    const user = await User.findOne({ email }).select('+password');
    if (!user) {
      return next(new AppError('Invalid email or password', 401));
    }

    // Check if account is locked
    if (user.isLocked) {
      return next(
        new AppError('Account temporarily locked due to too many failed attempts. Try again in 2 hours.', 423)
      );
    }

    // Check if account is suspended
    if (user.isSuspended) {
      return next(
        new AppError('Your account has been suspended. Please contact support.', 403)
      );
    }

    // Check if account is deactivated
    if (!user.isActive) {
      return next(
        new AppError('Your account has been deactivated. Please contact support to reactivate.', 403))
    }

    // Verify password
    const isPasswordCorrect = await user.comparePassword(password);
    if (!isPasswordCorrect) {
      await user.incrementLoginAttempts();
      return next(new AppError('Invalid email or password', 401));
    }

    // Check email verification
    if (!user.isEmailVerified) {
      return next(
        new AppError('Please verify your email before logging in', 401)
      );
    }

    // Reset login attempts on successful login
    if (user.loginAttempts > 0) {
      await user.updateOne({
        $set: { loginAttempts: 0 },
        $unset: { lockUntil: 1 },
      });
    }

    await sendTokenResponse(user, 200, res);
  } catch (error) {
    next(error);
  }
};

// REFRESH TOKEN
exports.refreshToken = async (req, res, next) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return next(new AppError('Refresh token is required', 400));
    }

    // Verify refresh token
    const decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);

    // Find user with this refresh token
    const user = await User.findOne({
      _id: decoded.userId,
      refreshToken,
    });

    if (!user) {
      return next(new AppError('Invalid refresh token', 401));
    }

    // Generate new access token only
    const newAccessToken = generateAccessToken(user._id);

    res.status(200).json({
      status: 'success',
      accessToken: newAccessToken,
    });
  } catch (error) {
    if (error.name === 'JsonWebTokenError') {
      return next(new AppError('Invalid refresh token', 401));
    }
    if (error.name === 'TokenExpiredError') {
      return next(new AppError('Refresh token expired. Please log in again', 401));
    }
    next(error);
  }
};

// FORGOT PASSWORD
exports.forgotPassword = async (req, res, next) => {
  try {
    const { email } = req.body;

    const user = await User.findOne({ email });
    if (!user) {
      return next(new AppError('No account found with that email', 404));
    }

    const resetToken = user.generatePasswordResetToken();
    await user.save({ validateBeforeSave: false });

    await sendPasswordResetEmail(user, resetToken);

    res.status(200).json({
      status: 'success',
      message: 'Password reset link sent to your email',
      ...(process.env.NODE_ENV === 'development' && { resetToken })
    });
  } catch (error) {
    next(error);
  }
};

// RESET PASSWORD
exports.resetPassword = async (req, res, next) => {
  try {
    const hashedToken = crypto
      .createHash('sha256')
      .update(req.params.token)
      .digest('hex');

    const user = await User.findOne({
      passwordResetToken: hashedToken,
      passwordResetExpires: { $gt: Date.now() },
    });

    if (!user) {
      return next(new AppError('Invalid or expired reset token', 400));
    }

    user.password = req.body.password;
    user.passwordResetToken = undefined;
    user.passwordResetExpires = undefined;
    await user.save();

    res.status(200).json({
      status: 'success',
      message: 'Password reset successful. Please log in with your new password.',
    });
  } catch (error) {
    next(error);
  }
};

// LOGOUT
exports.logout = async (req, res, next) => {
  try {
    await User.findByIdAndUpdate(req.user.id, {
      refreshToken: undefined,
    });

    res.status(200).json({
      status: 'success',
      message: 'Logged out successfully',
    });
  } catch (error) {
    next(error);
  }
};