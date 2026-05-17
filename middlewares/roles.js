const AppError = require('./errorHandler');

// Restrict to Roles
exports.restrictTo = (...roles) => {
    return (req, res, next) => {
        if (!roles.includes(req.user.role)) {
            return next(
                new AppError('You do not have permission to perform this action.', 403)
            );
        }
        next();
    };
};

// Require Email Verification
exports.requireEmailVerification = (req, res, next) => {
    if (!req.user.isEmailVerified) {
        return next(
            new AppError('Please verify your email address to access this feature.', 403)
        );
    }
    next();
};

// Require KYC
exports.requireKYC = (req, res, next) => {
    if (req.user.kyc.status !== 'verified') {
        return next(
            new AppError(
                'KYC verification required to access this feature. Please submit your documents', 403
            )
        );
    }
    next();
};

// Business Only
exports.businessOnly = (req, res, next) => {
    if (req.user.accountType !== 'business') {
        return next(
            new AppError('This feature is only available for business accounts.', 403)
        );
    }
    next();
};