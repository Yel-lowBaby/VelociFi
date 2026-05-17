const Account = require('../models/Account');
const Transaction = require('../models/Transaction');
const AppError = require('../middlewares/errorHandler');
const crypto = require('crypto');
const {
    calculateExchange,
    calculateTransferFee,
    getSupportedRates
} = require('../services/exchangeService');
const {
    initializeTransaction,
    verifyTransaction,
    verifyWebhookSignature
} = require('../services/paymentService');
const { sendTransactionAlert } = require('../services/emailService');

// GET WALLET BALANCES
exports.getBalances = async (req, res, next) => {
    try {
        const account = await Account.findOne({ user: req.user.id });

        if (!account) {
            return next(new AppError('Account not found', 404));
        }

        const balances = account.wallets
            .filter((w) => w.isActive)
            .map((w) => ({
                currency: w.currency,
                balance: w.balance,
                ledgerBalance: w.ledgerBalance,
                isActive: w.isActive
            }));

            res.status(200).json({
                status: 'success',
                data: {
                    accountNumber: account.accountNumber,
                    defaultCurrency: account.defaultCurrency,
                    balances
                },
            });

    } catch(error) {
        next(error);
    }
};


// GET EXCHANGE RATES
exports.getExchangeRates = async (req, res, next) => {
    try {
        const { base } = req.query;
        const rates = await getSupportedRates(base || 'NGN');
        
        res.status(200).json({
            status: 'success',
            data: rates
        });

    } catch(error) {
        next(error);
    }
};

// PREVIEW EXCHANGE
exports.previewExchange = async (req, res, next) => {
    try {
        const { fromCurrency, toCurrency, amount } = req.body;

        if (!fromCurrency || !toCurrency || !amount) {
            return next(
                new AppError('Please provide fromCurrency, toCurrency and amount', 400)
            );
        }

        if (amount <= 0) {
            return next(new AppError('Amount must be greater than zero.', 400));
        }

        const preview = await calculateExchange(
            fromCurrency.toUpperCase(),
            toCurrency.toUpperCase(),
            parseFloat(amount)
        );

        res.status(200).json({
            status: 'success',
            message: 'Exchange preview generated successfully.',
            data: { preview },
        });

    } catch(error) {
        next(error);
    }
};

// EXCHANGE CURRENCY
exports.exchangeCurrency = async (req, res, next) => {
    try {
        const { fromCurrency, toCurrency, amount, pin } = req.body;

        if (!fromCurrency || !toCurrency || !amount || !pin) {
            return next(
                new AppError('Please provide fromCurrency, toCurrency, amount and PIN.', 400)
            );
        }

        if (fromCurrency.toUpperCase() === toCurrency.toUpperCase()) {
            return next(
                new AppError('Cannot exchange between the same currency.', 400)
            );
        }

        // Verify transaction PIN
        const user = await require('../models/User')
            .findById(req.user.id)
            .select('+transactionPin');

        if (!user.transactionPin) {
            return next(
                new AppError('Please set a transaction PIN before making exchanges.', 400)
            );
        }

        const isPinCorrect = await user.compareTransactionPin(pin);
        if (!isPinCorrect) {
            return next(new AppError('Incorrect transaction PIN.', 401));
        }

        const account = await Account.findOne({ user: req.user.id });

        if (!account) {
            return next(new AppError('Account not found.', 404));
        }

        // Check source wallet exists
        const fromWallet = account.wallets.find(
            (w) => w.currency === fromCurrency.toString().toUpperCase().trim()
        );

        if (!fromWallet) {
            return next(
                new AppError(
                    `You do not have a ${fromCurrency.toUpperCase()} wallet.`,
                    400
                )
            );
        }

        // Check destination wallet exists
        const toWallet = account.getWallet(toCurrency.toUpperCase());
        if (!toWallet) {
            return next(
                new AppError(
                    `You do not have a ${toCurrency.toUpperCase()} wallet. Please create it first.`,
                    400
                )
            );
        }

        // Calculate exchange
        const exchangeDetails = await calculateExchange(
            fromCurrency.toUpperCase(),
            toCurrency.toUpperCase(),
            parseFloat(amount)
        );

        // Check sufficient balance
        if (!account.hasSufficientBalance(fromCurrency.toUpperCase(), parseFloat(amount))) {
            return next(
                new AppError(
                    `Insufficent ${fromCurrency.toUpperCase()} balance, Available: ${fromWallet.balance}`,
                    400
                )
            );
        }

        // Snapshot balances before
        const fromBalanceBefore = fromWallet.balance;
        const toBalanceBefore = toWallet.balance;

        // Deduct from source wallet
        fromWallet.balance = parseFloat(
            (fromWallet.balance - parseFloat(amount)).toFixed(2)
        );

        // Credit destination wallet
        toWallet.balance = parseFloat(
            (toWallet.balance + exchangeDetails.toAmount).toFixed(2)
        );

        await account.save();

        // Create transaction record
        const transaction = await Transaction.create({
            type: 'exchange',
            status: 'completed',
            amount: parseFloat(amount),
            currency: fromCurrency.toUpperCase(),
            sender: {
                user: req.user.id,
                account: account._id,
                accountNumber: account.accountNumber,
                name: account.accountName
            },

            receiver: {
                user: req.user.id,
                account: account._id,
                accountNumber: account.accountNumber,
                name: account.accountName
            },

            exchange: {
                fromCurrency: exchangeDetails.fromCurrency,
                toCurrency: exchangeDetails.toCurrency,
                fromAmount: exchangeDetails.fromAmount,
                toAmount: exchangeDetails.toAmount,
                rate: exchangeDetails.rate,
                fee: exchangeDetails.fee
            },

            fee: exchangeDetails.fee,
            senderBalanceBefore: fromBalanceBefore,
            senderBalanceAfter: fromWallet.balance,
            receiverBalanceBefore: toBalanceBefore,
            receiverBalanceAfter: toWallet.balance,
            description: `Exchange ${fromCurrency.toUpperCase()} to ${toCurrency.toUpperCase()}`,
            metadata: {
                ipAddress: req.ip
            }
        });

        // Send transaction alert
        await sendTransactionAlert(req.user, {
            type: 'debit',
            amount: parseFloat(exchangeDetails.fromAmount),
            currency: fromCurrency.toUpperCase(),
            description: transaction.description,
            reference: transaction.reference,
            createdAt: transaction.createdAt,
            balanceAfter: fromWallet.balance
        });

        res.status(200).json({
            status: 'success',
            message: `Successfully exchanged ${fromCurrency.toUpperCase()} to ${toCurrency.toUpperCase()}`,
            data: {
                transaction: {
                    reference: transaction.reference,
                    exchange: exchangeDetails,
                    balances: {
                        [fromCurrency.toUpperCase()]: fromWallet.balance,
                        [toCurrency.toUpperCase()]: toWallet.balance
                    },
                },
            },
        });
    } catch(error) {
        next(error);
    }
};

// FUND WALLET (Simulate Paystack)
exports.initializeFunding = async (req, res, next) => {
    try {
        const { amount, currency } = req.body;

        if (!amount || !currency) {
            return next(new AppError('Please provide amount and currency.', 400));
        }

        if (amount < 100) {
            return next(new AppError('Minimum funding amount is 100.', 400));
        }

        const account = await Account.findOne({ user: req.user.id });

        if (!account) {
            return next(new AppError('Account not found.', 404));
        }

        const wallet = account.wallets.find(
            (w) => w.currency === currency.toString().toUpperCase().trim()
        );
        
        if (!wallet) {
            return next(
                new AppError(
                    `You do not have a ${currency.toUpperCase()} wallet.`,
                    400
                )
            );
        }

        // Initialize Paystack transaction
        const payment = await initializeTransaction({
            email: req.user.email,
            amount: parseFloat(amount),
            currency: currency.toUpperCase(),
            metadata: {
                userId: req.user.id,
                accountId: account._id.toString(),
                accountNumber: account.accountNumber,
                currency: currency.toUpperCase(),
                type: 'Wallet_funding',
            },
            callbackUrl: `${process.env.CLIENT_URL}/payment/callback`,
        });

        // Create pending transaction record
        await Transaction.create({
            type: 'deposit',
            status: 'pending',
            amount: parseFloat(amount),
            currency: currency.toUpperCase(),
            receiver: {
                user: req.user.id,
                account: account._id,
                accountNumber: account.accountNumber,
                name: account.accountName
            },
            description: `Wallet funding - ${currency.toUpperCase()}`,
            gateway: {
                name: 'paystack',
                reference: payment.reference,
                status: 'pending'
            },
            metadata: {
                ipAddress: req.ip
            },
        });

        res.status(200).json({
            status: 'success',
            message: 'Payment initialized. Complete payment using the authorization URL.',
            data: {
                authorizationUrl: payment.authorizationUrl,
                accessCode: payment.accessCode,
                reference: payment.reference,
                amount: parseFloat(amount),
                currency: currency.toUpperCase(),
                },
        });

    } catch(error) {
        next(error);
    }
}

// VERIFY FUNDING & CREDIT WALLET
exports.verifyFunding = async (req, res, next) => {
    try {
        const { reference } = req.params;

        // Verify with Paystack
        const payment = await verifyTransaction(reference);

        if (payment.status !== 'success') {
            return next(
                new AppError(`Payment ${payment.status}. Please try again.`, 400)
            );
        }

        // Find pending transaction
        const transaction = await Transaction.findOne({
            'gateway.reference': reference,
            status: 'pending'
        });

        if (!transaction) {
            return next(
                new AppError('Transaction not found or already processed.', 404)
            );
        }

        // Get account
        const account = await Account.findById(transaction.receiver.account);

        const wallet = account.wallets.find(
            (w) => w.currency === payment.currency.toUpperCase()
        );

        if (!wallet) {
            return next(
                new AppError('Wallet not found for this currency.', 400)
            );
        }

        // Snapshot balance
        const balanceBefore = wallet.balance;

        // Credit wallet
        wallet.balance = parseFloat(
            (wallet.balance + payment.amount).toFixed(2)
        );
        wallet.ledgerBalance = wallet.balance;

        await account.save();

        // Update transaction record
        transaction.status = 'completed';
        transaction.receiverBalanceBefore = balanceBefore;
        transaction.receiverBalanceAfter = wallet.balance;
        transaction.gateway.status = 'success';
        transaction.gateway.response = payment;
        await transaction.save();
        
        // Send alert
        await sendTransactionAlert(req.user, {
            type: 'credit',
            amount: payment.amount,
            currency: payment.currency.toUpperCase(),
            description: transaction.description,
            reference: transaction.reference,
            createdAt: transaction.createAt,
            balanceAfter: wallet.balance
        });

        res.status(200).json({
            status: 'success',
            message: 'Wallet funded successfully.',
            data: {
                transaction: {
                    reference: transaction.reference,
                    amount: payment.amount,
                    currency: payment.currency.toUpperCase(),
                    balanceBefore,
                    balanceAfter: wallet.balance,
                    paidAt: payment.paidAt,
                    channel: payment.channel
                },
            },
        });

    } catch(error) {
        next(error);
    }
};

// PAYSTACK WEBHOOK
exports.paystackWebhook = async (req, res, next) => {
  try {
    const signature = req.headers['x-paystack-signature'];
    const rawBody = req.body;

    if (!signature) {
      return res.sendStatus(401);
    }

    const hash = crypto
      .createHmac('sha512', process.env.PAYSTACK_SECRET_KEY)
      .update(rawBody)
      .digest('hex');

    if (hash !== signature) {
      return res.sendStatus(401);
    }

    const event = JSON.parse(rawBody.toString());

    if (event.event === 'charge.success') {
      const { reference, amount, currency, metadata } = event.data;

      if (metadata?.type !== 'wallet_funding') return res.sendStatus(200);

      const transaction = await Transaction.findOne({
        'gateway.reference': reference,
        status: 'pending',
      });

      if (!transaction) return res.sendStatus(200);

      const account = await Account.findById(transaction.receiver.account);
      const wallet = account.wallets.find(
        (w) => w.currency === currency.toUpperCase()
      );

      if (!wallet) return res.sendStatus(200);

      const balanceBefore = wallet.balance;
      const fundAmount = amount / 100;

      wallet.balance = parseFloat((wallet.balance + fundAmount).toFixed(2));
      wallet.ledgerBalance = wallet.balance;

      await account.save();

      transaction.status = 'completed';
      transaction.receiverBalanceBefore = balanceBefore;
      transaction.receiverBalanceAfter = wallet.balance;
      transaction.gateway.status = 'success';
      transaction.gateway.response = event.data;
      await transaction.save();

      const User = require('../models/User');
      const user = await User.findById(transaction.receiver.user);

      if (user) {
        await sendTransactionAlert(user, {
          type: 'credit',
          amount: fundAmount,
          currency: currency.toUpperCase(),
          description: transaction.description,
          reference: transaction.reference,
          createdAt: transaction.createdAt,
          balanceAfter: wallet.balance,
        });
      }
    }

    res.sendStatus(200);
  } catch (error) {
    console.error('Webhook error:', error);
    res.sendStatus(200);
  }
};

// ─── SIMULATE FUNDING (Non-NGN currencies) ───────────────────────
exports.simulateFunding = async (req, res, next) => {
  try {
    const { amount, currency } = req.body;

    if (!amount || !currency) {
      return next(new AppError('Please provide amount and currency.', 400));
    }

    if (currency.toUpperCase() === 'NGN') {
      return next(
        new AppError(
          'NGN funding must go through Paystack. Use /fund/initialize instead.',
          400
        )
      );
    }

    if (amount <= 0) {
      return next(new AppError('Amount must be greater than zero.', 400));
    }

    const account = await Account.findOne({ user: req.user.id });

    const wallet = account.wallets.find(
      (w) => w.currency === currency.toString().toUpperCase().trim()
    );

    if (!wallet) {
      return next(
        new AppError(`You do not have a ${currency.toUpperCase()} wallet.`, 400)
      );
    }

    const balanceBefore = wallet.balance;

    wallet.balance = parseFloat(
      (wallet.balance + parseFloat(amount)).toFixed(2)
    );
    wallet.ledgerBalance = wallet.balance;

    await account.save();

    const transaction = await Transaction.create({
      type: 'deposit',
      status: 'completed',
      amount: parseFloat(amount),
      currency: currency.toUpperCase(),
      receiver: {
        user: req.user.id,
        account: account._id,
        accountNumber: account.accountNumber,
        name: account.accountName,
      },
      receiverBalanceBefore: balanceBefore,
      receiverBalanceAfter: wallet.balance,
      description: `Simulated wallet funding - ${currency.toUpperCase()}`,
      gateway: {
        name: 'simulated',
        reference: `SIM-${Date.now()}`,
        status: 'success',
      },
      metadata: {
        ipAddress: req.ip,
      },
    });

    await sendTransactionAlert(req.user, {
      type: 'credit',
      amount: parseFloat(amount),
      currency: currency.toUpperCase(),
      description: transaction.description,
      reference: transaction.reference,
      createdAt: transaction.createdAt,
      balanceAfter: wallet.balance,
    });

    res.status(200).json({
      status: 'success',
      message: `${currency.toUpperCase()} wallet funded successfully. Note: This is a simulated funding for non-NGN currencies.`,
      data: {
        transaction: {
          reference: transaction.reference,
          amount: parseFloat(amount),
          currency: currency.toUpperCase(),
          balanceBefore,
          balanceAfter: wallet.balance,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};