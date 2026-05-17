const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');

const transactionSchema = new mongoose.Schema(
    {
        // Reference
        reference:  {
            type: String,
            unique: true,
            default: () => `VFI-${uuidv4().replace(/-/g, '').substring(0, 16).toUpperCase()}`
        },

        // Parties
        sender: {
            user: {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'User'
            },

            account: {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'Account'
            },

            accountNumber: String,

            name: String,
        },

        receiver: {
            user: {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'User'
            },

            account: {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'Account'
            },

            accountNumber: String,

            name: String,
        },

        // Transaction Details
        type: {
            type: String,
            enum: [
                'transfer',
                'deposit',
                'withdrawal',
                'exchange',
                'payment',
                'reversal',
                'fee'
            ],
            required: true
        },

        status: {
            type: String,
            enum: ['pending', 'processing', 'completed', 'failed', 'reversal'],
            default: 'pending'
        },
        
        amount: {
            type: Number,
            required: true,
            min: [1, 'Amount must be at least 1'],
        },

        currency: {
            type: String,
            required: true,
            uppercase: true
        },

        // Exchange Specific
        exchange: {
            fromCurrency: String,
            toCurrency: String,
            fromAmount: Number,
            toAmount: Number,
            rate: Number,
            fee: Number
        },

        // Balances
        senderBalanceBefore: Number,
        senderBalanceAfter: Number,
        receiverBalanceBefore: Number,
        receiverBalanceAfter: Number,

        // Metadata
        description: {
            type: String,
            trim: true,
            maxlength: [100, 'Description cannot exceed 100 characters']
        },

        narration: String,

        category: {
            type: String,
            enum: [
                'transfer',
                'bills',
                'shopping',
                'food',
                'transport',
                'salary',
                'investment',
                'other'
            ],
            default: 'other'
        },

        // Fees
        fee: {
            type: Number,
            default: 0
        },

        feeBearer: {
            type: String,
            enum: ['sender', 'receiver'],
            default: 'sender'
        },

        // Flags
        isReversed: {
            type: Boolean,
            default: false
        },

        reversalReference: String,

        isFlagged: {
            type: Boolean,
            default: false
        },

        flagReason: String,

        // Payment Gateway
        gateway: {
            name: String,
            reference: String,
            status: String,
            response: mongoose.Schema.Types.Mixed
        },

        // IP & Device
        metadata: {
            ipAddress: String,
            deviceInfo: String,
            location: String
        },
    },
    {
        timestamps: true
    }
);

// Indexes
transactionSchema.index({ 'sender.user': 1 });
transactionSchema.index({ 'receiver.user': 1 });
transactionSchema.index({ status: 1 });
transactionSchema.index({ type: 1 });
transactionSchema.index({ createdAt: -1 });

// Static: Get User Transactions
transactionSchema.statics.getUserTransactions = async function (
    userId,
    filters = {}
) {
    const query = {
        $or: [{ 'sender.user': userId }, { 'receiver.user': userId }],
        ...filters,
    };
    return await this.find(query).sort({ createdAt: -1 });
};

const Transaction = mongoose.model('Transaction', transactionSchema);

module.exports = Transaction;