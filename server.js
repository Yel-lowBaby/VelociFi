const dotenv = require('dotenv');
const path = require('path');
dotenv.config({ path: path.join(__dirname, '.env') });

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const hpp = require('hpp');
const morgan = require('morgan');
const connectDB = require('./config/db');
const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes')
const walletRoutes = require('./routes/walletRoutes');
const transferRoutes = require('./routes/transferRoutes');
const businessRoutes = require('./routes/businessRoutes');
const adminRoutes = require('./routes/adminRoutes');

// Connect to database
connectDB();

const app = express();

// Security Middleware
app.use(helmet());

app.use(cors({
    origin: process.env.CLIENT_URL || '*',
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));

// Rate limiting
const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, //15 minutes
    max: 100, // max 100 requests per window
    message: {
        status: 'error',
        message: "Too many requests from this IP, please try again after 15 minutes"
    }
});
app.use('/api', limiter);

// Stricter limit for auth routes
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: {
        status: 'error',
        message: 'Too many auth attempts, please try again after 15 minutes'
    },
});
app.use('/api/v1/auth', authLimiter);

// Paystack Webhook (must be before body parsers)
app.post(
    '/api/v1/wallets/webhook/paystack',
    express.raw({ type: 'application/json' }),
    require('./controllers/walletController').paystackWebhook
);

// Body Parsers
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Data Sanitization
// Custom NoSQL Injection Sanitizer 
app.use((req, res, next) => {
    const sanitize = (obj) => {
        if (!obj || typeof obj !== 'object') return;
        Object.keys(obj).forEach((key) =>  {
            if (key.startsWith('$') || key.includes('.')) {
                delete obj[key];
            } else if (typeof obj[key] === 'object') {
                sanitize(obj[key]);
            }
        });
    };
    sanitize(req.body);
    sanitize(req.params);
    next();
});

//Against HTTP parameter pollution
app.use(hpp({
    whitelist: ['currency', 'type', 'status', 'page', 'limit']
}));

// Request Logging
if (process.env.NODE_ENV === 'development') {
    app.use(morgan('dev'));
}

// Health Check
app.get('/', (req, res) => {
    res.status(200).json({
        status: "success",
        message: "Welcome to VelociFi API",
        version: "1.0.0",
        environment: process.env.NODE_ENV
    });
});

// Routes
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/wallets', walletRoutes);
app.use('/api/v1/transfers', transferRoutes);
app.use('/api/v1/business', businessRoutes);
app.use('/api/v1/admin', adminRoutes);
    
// 404 Handler
app.use('*path', (req, res) => {
    res.status(404).json({
        status: 'error',
        message: `Route ${req.originalUrl} not found on this server` 
    });
});

// Global Error Handler
app.use((err, req, res, next) => {
    err.statusCode = err.statusCode || 500;
    err.status = err.status || 'error';

    if (res.headersSent) {
        return next(err)
    }

    // Operational errors - clean message only
    if (err.isOperational) {
        return res.status(err.statusCode).json({
            status: err.status,
            message: err.message
        });
    }

    res.status(err.statusCode).json({
        status: err.status,
        message: err.message,
        ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
    });
});

// Graceful Shutdown
process.on('unhandledRejection', (err) => {
    console.error('UNHANDLED REJECTION! Shutting down...');
    console.error(err.name, err.message);
    process.exit(1);
});

process.on('uncaughtException', (err) => {
    console.error('UNCAUGHT EXCEPTION! Shutting down...');
    console.error(err.name, err.message);
    process.exit(1);
})

// Start Server
const PORT = process.env.PORT || 1411
app.listen(PORT, () => {
    console.log(`VelociFi API running in ${process.env.NODE_ENV} mode on port ${PORT}`);
});