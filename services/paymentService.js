const axios = require('axios');
const crypto = require('crypto');
const AppError = require('../middlewares/errorHandler');

const PAYSTACK_BASE_URL = 'https://api.paystack.co';

const paystackRequest = async (method, endpoint, data = null) => {
    try {
        const config = {
            method,
            url: `${PAYSTACK_BASE_URL}${endpoint}`,
            headers: {
                Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
                'content-Type': 'application/json'
            },
        };

        if (data) config.data = data;

        const response = await axios(config);
        return response.data;

    } catch(error) {
        if (error.response) {
            throw new AppError(
                error.response.data.message || 'Paystack request failed',
                error.response.status
            );
        }
        throw new AppError('Payment service unavailable. Please try again.', 503);
    }
};

// Initialize Transaction
const initializeTransaction = async ({ email, amount, currency, metadata, callbackUrl }) => {
const data = {
    email,
    amount: Math.round(amount * 100), // Paystack uses kobo
    currency: currency || 'NGN',
    metadata,
    callback_url: callbackUrl || `${process.env.CLIENT_URL}/payment/callback`,
    channels: ['card', 'bank', 'ussd', 'mobile_money'],
};

    const response = await paystackRequest('POST', '/transaction/initialize',data);

    if (!response.status) {
        throw new AppError('Failed to initialize payment', 400);
    }

    return {
        authorizationUrl: response.data.authorization_url,
        accessCode: response.data.access_code,
        reference: response.data.reference
    };
};

// Verify Transaction
const verifyTransaction = async (reference) => {
    const response = await paystackRequest('GET', `/transaction/verify/${reference}`);

    if (!response.status) {
        throw new AppErro('Failed to verify payment', 400);
    }

        return {
            status: response.data.status,
            amount: response.data.amount / 100, // Convert back from kobo
            currency: response.data.currency,
            referenc: response.data.reference,
            paidAt: response.data.paid_at,
            channel: response.data.channel,
            customer: response.data.customer,
            metadata: response.data.metadata
        };
    };

// Verify Webhook Signature
const verifyWebhookSignature = (payload, signature) => {
    const hash = crypto
        .createHmac('sha512', process.env.PAYSTACK_SECRET_KEY)
        .update(JSON.stringify(payload))
        .digest('hex');
    return hash === signature;
};

// Initialize Transfer (Payout)
const initializeTransfer = async ({ amount, recipient, reason }) => {
    const data = {
        source: 'balance',
        amount: Math.round(amount * 100),
        recipient,
        reason
    };

    const response = await paystackRequest('POST', '/transfer', data);

    if (!response.status) {
        throw new AppError('Failed to initiakize transfer', 400);
    }

    return response.data;
};

// create Transfer Recipient
const createTransferRecipient = async ({ name, accountNumber, bankCode }) => {
    const data = {
        type: 'nuban',
        name,
        account_number: accountNumber,
        bank_code: bankCode,
        currency: 'NGN'
    };

    const response = await paystackRequest('POST', '/transferrecipient', data);

    if (!response.status) {
        throw new AppError('Failed to create transfer recipient', 400);
    }

    return response.data;
};

// Get Banks List
const getBanksList = async () => {
    const response = await paystackRequest('GET', '/bank?currency=NGN');

    if (!response.status) {
        throw new AppError('Failed to fetch banks list', 400);
    }

    return response.data;
};

// Resolve Account Number
const resolveAccountNumber = async (accountNumber, bankCode) => {
    const response = await paystackRequest(
        'GET',
        `/bank/resolve?account_number=${accountNumber}&bank_code=${bankCode}`
    );

    if (!response.status) {
        throw new AppError('Failed to resolve account number', 400);
    }

    return {
        accountNumber: response.data.account_number,
        accountName: response.data.account_name
    };
};

module.exports = {
    initializeTransaction,
    verifyTransaction,
    verifyWebhookSignature,
    initializeTransfer,
    createTransferRecipient,
    getBanksList,
    resolveAccountNumber
}