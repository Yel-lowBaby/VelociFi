const axios = require('axios');
const AppError = require('../middlewares/errorHandler');

const SUPPORTED_CURRENCIES = ['NGN', 'USD', 'EUR', 'GBP', 'KES', 'GHS', 'ZAR','CAD'];

// VelociFi Fee Structure
const FEE_STRUCTURE = {
    exchange: 0.015,    // 1.5% on currency exchange
    transfer: 0.01,     // 1% on transfers (capped)
    transferCap: 1000,  // Max transfer in NGN
    minTransfer: 10,    // Minimum transfer fee in NGN
};

// Cache Exchange Rates
let ratesCache = {
    rates: null,
    lastFetched: null,
    expiresIn: 30 * 60 * 1000 // 30 minutes
};

// Fetch Live Rates
const fetchLiveRates = async () => {
    try {
        // Check cache first
        if (
            ratesCache.rate &&
            ratesCache.lastFetched &&
            Date.now() - ratesCache.lastFetched < ratesCache.expiresIn
         ) {
            return ratesCache.rates;
        }

        const response = await axios.get(
            `https://v6.exchangerate-api.com/v6/${process.env.EXCHANGE_RATE_API_KEY}/latest/USD`
        );

        if (response.data.result !== 'success') {
            throw new AppError('Failed to fetch exchange rates', 500);
        }

        // Update Cache
        ratesCache.rates = response.data.conversion_rates;
        ratesCache.lastFetched = Date.now();

        return ratesCache.rates;
    } catch(error) {
        // If API fails but we have cached rates use them
        if (ratesCache.rates) {
            console.log('Exchange rate API failed. Using cached rates.');
            return ratesCache.rates;
        }
        throw new AppError('Exchange rate service unavailable. Please try again later.', 503);
    }
};

// Get Exchange Rate Between Two Currencies
const getExchangeRate = async (fromCurrency, toCurrency) => {
    if (fromCurrency === toCurrency) return 1;

    const rates = await fetchLiveRates();

    // All rates are relative to USD
    // Convert: fromCurrency -> USD -> toCurrency
    const fromRate = rates[fromCurrency];
    const toRate = rates[toCurrency];

    if (!fromRate || !toRate) {
        throw new AppError(
            `Exchange rate not available for ${fromCurrency} to ${currency}`, 400
        );
    }

    // Rate = how much toCurrency you get for 1 fromCurrency
    return toRate / fromRate;
};
    // Calculate Exchange
    const calculateExchange = async (fromCurrency, toCurrency, amount) => {
        if (!SUPPORTED_CURRENCIES.includes(fromCurrency)) {
            throw new AppError(`${fromCurrency} is not supported`, 400);
        }

        const rate = await getExchangeRate(fromCurrency, toCurrency);
        const convertedAmount = amount * rate;
        const fee = amount * FEE_STRUCTURE.exchange;
        const amountAfterFee = amount - fee;
        const finalAmount = amountAfterFee * rate;

        return {
            fromCurrency,
            toCurrency,
            fromAmount: amount,
            toAmount: parseFloat(finalAmount.toFixed(2)),
            grossAmount: parseFloat(convertedAmount.toFixed(2)),
            rate: parseFloat(rate.toFixed(6)),
            fee: parseFloat(fee.toFixed(2)),
            feePercentage: `${FEE_STRUCTURE.exchange * 100}%`
        };
    };

    // Calculate Transfer Fee
    const calculateTransferFee = (amount) => {
        let fee = amount * FEE_STRUCTURE.transfer;
        fee = Math.max(fee, FEE_STRUCTURE.minTransfer);
        fee = Math.min(fee, FEE_STRUCTURE.transferCap);
        return parseFloat(fee.toFixed(2));
    };

    // Get ALL Supported Rates
    const getSupportedRates = async (baseCurrency = 'NGN') => {
        const rates = await fetchLiveRates();
        const baseRate = rates[baseCurrency];

        const supportedRates = {}
            SUPPORTED_CURRENCIES.forEach((currency) => {
                if (currency !== baseCurrency) {
                    supportedRates[currency] = parseFloat(
                        (rates[currency] / baseRate).toFixed(6)
                    );
                }
            });

            return {
                base: baseCurrency,
                rates: supportedRates,
                lastUpdated: new Date(ratesCache.lastFetched).toString(),
            };
    };

    module.exports = {
        getExchangeRate,
        calculateExchange,
        calculateTransferFee,
        getSupportedRates,
        SUPPORTED_CURRENCIES,
        FEE_STRUCTURE
    };