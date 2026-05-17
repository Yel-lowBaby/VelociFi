const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");

const userSchema = new mongoose.Schema({
    // Personal Information
    firstName: {
        type: String,
        required: [true, 'First name is required'],
        trim: true
    },

    lastName: {
        type: String,
        required: [true, 'Last name is required'],
        trim: true
    },

    email: {
        type: String,
        required: [true, 'Email is required'],
        unique: true,
        lowercase: true,
        trim: true,
        match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email']
    },

    phone: {
        type: String,
        required: [true, 'Phone number is required'],
        unique: true,
        trim: true
    },

    password: {
        type: String,
        required: [true, 'Password is required'],
        minlength: [8, 'Password must be at least 8 characters'],
        select: false
    },

    transactionPin: {
        type: String,
        minlength: [4, 'Transaction PIN must be 4 digits'],
        select: false
    },

    // Role & Account Type
    role: {
        type: String,
        enum: ['individual', 'business', 'admin'],
        default: 'individual'
    },

    accountType: {
        type: String,
        enum: ['personal', 'business'],
        default: 'personal'
    },

    // KYC Verification
    kyc: {
        status: {
            type: String,
            enum: ['unverified', 'pending', 'verified', 'rejected'],
            default: 'unverified',
        },

        documentType: {
            type: String,
            enum: ['passport', 'national_id', 'drivers_license', 'voters_card'],
        },

        documentUrl: String,
        submittedAt: Date,
        reviewedAt: Date,
    },

    // Business Information (optional)
    business: {
        name: {
            type: String,
            trim: true
        },

        registrationNumber: {
            type: String,
            trim: true
        },

        industry: {
            type: String,
            enum: [
                'technology',
                'finance',
                'healthcare',
                'education',
                'retail',
                'manufacturing',
                'agriculture',
                'real_estate',
                'transportation',
                'hospitality',
                'media',
                'consulting',
                'other'
            ],
        },

        website: String,
        address: String,
        description: String,
        logo: String,
        isVerified: {
            type: Boolean,
            default: false
        },
        verifiedAt: Date
    },

    // Profile
    avatar: {
        type: String,
        default: null
    },

    dateOfBirth: Date,
    address: {
        street: String,
        city: String,
        state: String,
        country: {
            type: String,
            default: 'Nigeria'
        }
    },

    // Security
    isEmailVerified: {
        type: Boolean,
        default: false
    },

    isActive: {
        type: Boolean,
        default: true 
    },

    isSuspended: {
        type: Boolean,
        default: false
    },

    twoFactorEnabled: {
        type: Boolean,
        default: false
    },

    twoFactorOTPP: String,
    twoFactorOTPExpires: Date,

    // Password Reset
    passwordResetToken: String,
    passwordResetExpires: Date,
    passwordChangedAt: Date,

    // Email Verification
    emailVerificationToken: String,
    emailVerificationExpires: Date,

    // Refresh Token
    refreshToken: String,

    // Activity Tracking
    lastLogin: Date,
    loginAttempts: {
        type: Number,
        default: 0
    },

    lockUntil: Date,
    reactivatedAt: Date
}, {
    timestamps: true
});


// Virtual: Full Name
userSchema.virtual('fullName').get(function () {
    return `${this.firstName} ${this.lastName}`;
});

// Virtual: Is Account Locked
userSchema.virtual('islocked').get(function () {
    return !!(this.lockUntil && this.lockUntil > Date.now());
});

// Pre-save: Hash Password
userSchema.pre('save', async function () {
    if (!this.isModified('password')) return;
    this.password = await bcrypt.hash(this.password, 12);
});

// Pre-save: Hash Transaction PIN
userSchema.pre('save', async function () {
    if (!this.isModified('transactionPin')) return;
    this.transactionPin = await bcrypt.hash(this.transactionPin, 12);
});

// Pre-save: Set passwrodChangedAt
userSchema.pre('save', function () {
    if (!this.isModified('password') || this.isNew) return;
    this.passwordChangedAt = Date.now() - 1000;
});

// Method: Compare Password
userSchema.methods.comparePassword = async function (candidatePassword) {
    return await bcrypt.compare(candidatePassword, this.password); 
};

// Method: Compare Transaction PIN
userSchema.methods.compareTransactionPin = async function (candidatePin) {
    return await bcrypt.compare(candidatePin, this.transactionPin)
};

// Method: Generate Password Reset Token
userSchema.methods.generatePasswordResetToken = function () {
    const resetToken = crypto.randomBytes(32).toString('hex');
    this.passwordResetToken = crypto
        .createHash('sha256')
        .update(resetToken)
        .digest('hex');
    this.passwordResetExpires = Date.now() + 10 * 60 * 1000; // 10 minutes
    return resetToken;
}

// Method: Generate Email Verification Token
userSchema.methods.generateEmailVerificationToken = function () {
    const verifyToken = crypto.randomBytes(32).toString('hex');  
    this.emailVerificationToken = crypto
        .createHash('sha256')
        .update(verifyToken)
        .digest('hex');
    this.emailVerificationExpires = Date.now() + 24 * 60 * 60 * 1000; // 24 hours
    return verifyToken;
};

// Method: Generate 2FA OTP
userSchema.methods.generateTwoFactorOTP = function () {
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    this.twoFactorOTP = crypto
        .createHash('sha256')
        .update(otp)
        .digest('hex');
    this.twoFactorOTPExpires = Date.now() + 10 * 60 * 1000; // 10 minutes
    return otp;
};

// Mthod: Handle Failed Login Attempts
userSchema.methods.incrementLoginAttempts = async function () {
    if (this.lockUntil && this.lockUntil < Date.now()) {
        return await this.updateOne({
            $set: { loginAttempts: 1 },
            $unset: { lockUntil: 1 },
        });
    }

    const updates = { $inc: { loginAttempts: 1 } };
    if (this.loginAttempts + 1 >= 5 && !this.isLocked) {
        updates.$get = { lockUntil: Date.now() + 2 * 60 * 60 * 1000 }; // lock 2 hours
    }
    return await this.updateOne(updates);
};

module.exports = mongoose.model('User', userSchema);
