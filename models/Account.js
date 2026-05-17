const mongoose = require("mongoose");

const transactionHistorySchema = new mongoose.Schema({
    type: {
        type: String,
        enum: ['credit', 'debit'],
        required: true
    },

    amount: {
        type: Number,
        required: true
    },

    currency: {
        type: String,
        required: true
    },

    description: String,
    reference: String,
    balanceAfter: Number,
    createdAt: {
        type: Date,
        default: Date.now
    },
});

const walletSchema = new mongoose.Schema({
    currency: {
        type: String,
        required: true,
        uppercase: true,
        enum: ["NGN", 'USD', 'EUR', "GBP", "KES", "GHS", "ZAR", "CAD"],
    },

    balance: {
        type: Number,
        default: 0,
        min: [0, "Balance cannot be negative"],
    },

    isActive: {
        type: Boolean,
        default: true
    },

    ledgerBalance: {
        type: Number,
        default: 0
    },
});

const accountSchema = new mongoose.Schema({
    // Owner
    user: {
        type: String,
        unique: true,
        required: true
    },

    // Account Identity
    accountNumber: {
        type: String,
        unique: true,
        required: true
    },

    accountName: {
        type: String,
        required: true
    },

    accountType: {
        type: String,
        enum: ['personal', 'business'],
        default: 'personal',
    },

    // Transfer Aliases
    aliases: {
        phone: {
            type: String,
            unique: true,
            sparse: true // allows null withour breaking unique constraint
        },

        email: {
            type: String,
            unique: true,
            sparse: true
        },

        tag: {
            type: String,
            unique: true,
            sparse: true,
            lowercase: true,
            trim: true,
            match: [/^[a-zA-Z0-9_]{3,30}$/, 'Tag must be 3-20 alphanumeric characters'],
        },
    },

    // Wallets (one per currency)
    wallets: [walletSchema],

    // Default Currency
    defaultCurrency: {
        type: String,
        default: 'NGN',
        upperclass: true
    },

    // Liimits
    limits: {
        dailyTransfer: {
            type: Number,
            default: 1000000 // 1,000,000 NGN
        },

        singleTransfer: {
            type: Number,
            default: 50000 //50,000 NGN
        },

        dailyUsed: {
            type: Number,
            default: 0
        },

        limitResetAt: {
            type: Date,
            default: () => {
                const tomorrow = new Date();
                tomorrow.setHours(24, 0, 0, 0);
                return tomorrow;
            },
        },
    },

    // Status
    isActive: {
        type: Boolean,
        default: true
    },

    isFrozen: {
        type: Boolean,
        default: false
    },
    frozenReason: String,


    // Recent Transaction History (lightweight)
    recentTransactions: [transactionHistorySchema],

    // Business Specific
    business: {
        teamMembers: [
            {
                user: {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: 'User',
                },

                role: {
                    type: String,
                    enum: ['owner', 'admin', 'member'],
                    default: 'member'
                },

                addedAt: {
                    type: Date,
                    default: Date.now
                },
            },
        ],
        subAccounts: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'Account',
            },
        ],
},

// Beneficiaries
beneficiaries: [
    {
        nickname: String,
        accountNumber: String,
        accountName: String,
        bankName: String,
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
        },
        addedAt: {
            type: Date,
            default: Date.now
        },
    },
],
}, {
    timestamps: true
});

// Method: Get Wallet by Currency
accountSchema.methods.getWallet = function (currency) {
    return this.wallets.find(
        (w) => w.currency === currency.toString().toUpperCase().trim()
    );
};

accountSchema.methods.hasSufficientBalance = function (currency, amount) {
  const wallet = this.wallets.find(
    (w) => w.currency === currency.toString().toUpperCase().trim()
  );
  return wallet ? wallet.balance >= amount : false;
};

// Method: Get Balance by  Currency
accountSchema.methods.getBalance = function (currency) {
    const wallet = this.getWallet(currency);
    return wallet ? wallet.balance : 0;
};

// Method: Has Sufficeint Balance
accountSchema.methods.checkDailyLimit = function (amount) {
    if (Date.now() > this.limits.limitResetAt) {
        this.limits.dailyUsed = 0;
        this.limits.limitResetAt = new Date().setHours(24, 0, 0, 0);
    }
    return this.limits.dailyUsed + amount <= this.limits.dailyTransfer;
};

// Method: Add to Recent Transactions
accountSchema.methods.addRecentTransaction = function (transactionData) {
    this.recentTransactions.unshift(transactionData);
    if (this.recentTransactions.length > 10) {
        this.recentTransactions = this.recentTransactions.slice(0, 10);
    }
};

// Static: Find by Account Number or Alias
accountSchema.statics.findByIdentifier = async function (identifier) {
    return await this.findOne({
        $or: [
            { accountNumber: identifier },
            { 'aliases.phone': identifier },
            { 'aliases.email': identifier.toLowerCase() },
            { 'aliases.tag': identifier.toLowerCase() },
        ],
    });
};

// Pre Delete: Remove from parent sub accounts
accountSchema.pre('findOneAndDelete', async function () {
  const account = await this.model.findOne(this.getFilter());
  if (account) {
    await this.model.updateMany(
      { 'business.subAccounts': account._id },
      { $pull: { 'business.subAccounts': account._id } }
    );
  }
});


module.exports = mongoose.model('Account', accountSchema);