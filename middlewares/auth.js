const jwt = require('jsonwebtoken');
const User = require('../models/User');
const AppError = require('./errorHandler');

// Protect route
exports.protect = async (req, res, next) => {
    try {
        // Get token from header
        let token;
        if (
            req.headers.authorization &&
            req.headers.authorization.startsWith('Bearer ')
        ) {
            token = req.headers.authorization.split(' ')[1];
        }

        if (!token) {
            return next(
                new AppError('You are not logged in. Please log in to continue.', 401)
            );
        }

        // Verify token
        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        // Check if user still exists
        const user = await User.findById(decoded.userId);
        if (!user) {
            return next(
                new AppError('The user belonging to this token no longer exists.', 401)
            );
        }

        // Check if user is deactivated
        if (!user.isActive) {
            return next(
                new AppError('Your account has been deactivated. Please contact support to reactivate.', 403)
            );
        }

        // Check if account was reactivated after token was issued
        if (user.reactivatedAt) {
            const reactivatedTimestamp = parseInt(
                user.reactivatedAt.getTime() / 1000,
                10
            );
            if (decoded.iat < reactivatedTimestamp) {
                return next(
                    new AppError(
                        'Your account was recently reactivated. Please log in again.',
                        401
                    )
                );
            }
        }

        // Check if user is suspended
        if (user.isSuspended) {
            return next(
                new AppError('Your account has been suspended. Please contact support.', 403)
            );
        }

        // Check if password was changed after token was issued
        if (user.passwordChangedAt) {
            const changedTimestamp = parseInt(
                user.passwordChangedAt.getTime() / 1000,
                10
            );
            if (decoded.iat < changedTimestamp) {
                return next(
                    new AppError('Your password was recently changed. Please log in again.', 401)
                );
            }
        }

        // Attach user to request
        req.user = user;
        next();

    } catch(error) {
        if (error.name === 'JsonWebTokenError') {
            return next(new AppError('Invalid token. Please log in again', 401));
        }
        if (error.name === 'TokenExpiredError') {
            return next(new AppError('Your token has expired. Please log in again', 401));
        }
        next(error);
    }
};