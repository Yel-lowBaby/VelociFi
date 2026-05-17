# VelociFi API

> **Speed of Money** — A production-grade multi-currency fintech REST API

[![Node.js](https://img.shields.io/badge/Node.js-18+-green)](https://nodejs.org)
[![Express](https://img.shields.io/badge/Express-5.x-blue)](https://expressjs.com)
[![MongoDB](https://img.shields.io/badge/MongoDB-Atlas-green)](https://mongodb.com/atlas)
[![Paystack](https://img.shields.io/badge/Paystack-Test_Mode-blue)](https://paystack.com)

---

## About

VelociFi is a full-featured fintech REST API that enables fast, borderless money movement across multiple currencies. Built as a portfolio project to demonstrate real-world backend engineering — not a tutorial clone.

The name comes from *velocity* — because in a modern economy, the speed at which money moves determines everything.

Every architectural decision mirrors how real financial institutions operate:
- Account numbers follow the Nigerian 10-digit standard with a custom `1411` prefix
- Transfers use a 1% fee structure with floor and ceiling caps
- Failed transactions are automatically rolled back
- KYC verification gates high-value operations
- Dual token authentication matches industry security standards

---

## Features

### Authentication & Security
- JWT access tokens (7 days) + refresh tokens (30 days)
- Email verification before account activation
- Account lockout after 5 failed login attempts (2-hour lock)
- Transaction PIN required for all financial operations
- Password reset via secure tokenized email link
- NoSQL injection protection and HTTP parameter pollution prevention

### Multi-Currency Wallets
- Supports NGN, USD, EUR, GBP, KES, GHS, ZAR, CAD
- Live exchange rates via ExchangeRate API (30-minute cache)
- 1.5% exchange fee with full preview before execution
- NGN funding via Paystack (test mode) with webhook support
- Simulated funding for non-NGN currencies

### Transfers & Payments
- Send money using account number, phone, email, or @tag
- Transfer fee: 1% (minimum ₦10, maximum ₦1,000)
- Daily transfer limit: ₦1,000,000
- Single transfer limit: ₦100,000
- Automatic rollback on transfer failure
- Dual email alerts — sender debit + receiver credit
- Saved beneficiaries for quick repeat transfers
- Full transaction history with search, filter, sort, and pagination

### Business Accounts
- Team members with admin and member roles
- Up to 5 sub-accounts per business with independent account numbers
- Bulk disbursements to up to 50 recipients in one request
- Invoice generation with line items, VAT (7.5%), and due dates
- Business profile with logo upload

### KYC Verification
- Document upload via Cloudinary (passport, national ID, driver's license, voter's card)
- Admin review workflow — approve or reject with reason
- KYC gates all financial transactions

### Admin Controls
- Platform-wide dashboard statistics
- User management — suspend, unsuspend, search, filter
- Account management — freeze, unfreeze, adjust limits
- Transaction oversight — flag suspicious, reverse completed transfers
- Full audit trail on every operation

---

## Tech Stack

| Layer | Technology |
|-------|------------|
| Runtime | Node.js v18+ |
| Framework | Express 5.x |
| Database | MongoDB Atlas + Mongoose 9 |
| Authentication | JWT + bcryptjs |
| Payments | Paystack (test mode) |
| Exchange Rates | ExchangeRate API |
| File Storage | Cloudinary |
| Email | Nodemailer + Gmail SMTP |
| Security | Helmet, CORS, Rate Limiting, HPP |

---

## Project Structure

velocifi-api/
├── config/
│   ├── db.js              # MongoDB connection with auto-reconnect
│   └── cloudinary.js      # Cloudinary configuration
├── controllers/
│   ├── authController.js      # Register, login, tokens, password
│   ├── userController.js      # Profile, wallets, settings
│   ├── walletController.js    # Balances, exchange, funding
│   ├── transferController.js  # Transfers, beneficiaries, history
│   ├── businessController.js  # Business features
│   └── adminController.js     # Admin controls, KYC
├── middlewares/
│   ├── auth.js            # JWT verification, protect routes
│   ├── roles.js           # Role restrictions, KYC gates
│   └── errorHandler.js    # Custom AppError class
├── models/
│   ├── User.js            # User schema with pre-save hooks
│   ├── Account.js         # Multi-wallet account schema
│   └── Transaction.js     # Transaction ledger schema
├── routes/
│   ├── authRoutes.js
│   ├── userRoutes.js
│   ├── walletRoutes.js
│   ├── transferRoutes.js
│   ├── businessRoutes.js
│   └── adminRoutes.js
├── services/
│   ├── emailService.js    # Branded email templates
│   ├── exchangeService.js # Live rates + fee calculation
│   └── paymentService.js  # Paystack integration
├── utils/
│   └── generateAccountNumber.js  # 1411XXXXXX generator
├── .env                   # Environment variables (never commit)
├── .gitignore
└── server.js              # Entry point

---

## Getting Started

### Prerequisites
- Node.js v18 or higher
- MongoDB Atlas account (free tier works)
- Paystack account (test keys from dashboard)
- Cloudinary account (free tier works)
- Gmail account with 2FA enabled for App Password

### Installation

```bash
git clone https://github.com/Yel-lowBaby/VelociFi.git
cd VelociFi
npm install
```

### Environment Variables

Create a `.env` file in the root directory and populate all values:

```env
# Server
PORT=1411
NODE_ENV=development
CLIENT_URL=http://localhost:1411

# Database
MONGO_URI=mongodb+srv://username:password@cluster0.xxxxx.mongodb.net/VelociFi?retryWrites=true&w=majority&appName=Cluster0

# JWT
JWT_SECRET=your_super_secret_jwt_key_minimum_32_characters
JWT_EXPIRES_IN=7d
JWT_REFRESH_SECRET=your_super_secret_refresh_key_minimum_32_characters
JWT_REFRESH_EXPIRES_IN=30d

# Cloudinary
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_api_key
CLOUDINARY_API_SECRET=your_api_secret

# Email (Gmail)
EMAIL_HOST=smtp.gmail.com
EMAIL_PORT=587
EMAIL_USER=your_email@gmail.com
EMAIL_PASS=your_16_character_app_password
EMAIL_FROM=VelociFi <your_email@gmail.com>

# Exchange Rates
EXCHANGE_RATE_API_KEY=your_exchangerate_api_key

# Paystack
PAYSTACK_SECRET_KEY=your_secret_key_here
PAYSTACK_PUBLIC_KEY=your_public_key_here
```

### Running The App

```bash
# Development (with auto-restart)
npm run dev

# Production
npm start
```

Server starts at `http://localhost:1411`

Health check: `GET http://localhost:1411/`

---

## API Reference

**Base URL (Development):** `http://localhost:1411/api/v1`

**Postman Documentation:** `https://documenter.getpostman.com/view/52437339/2sBXqRiGpF`

### Authentication
All protected routes require a Bearer token in the Authorization header:
Authorization: Bearer <your_access_token>

### Account Numbers
Every VelociFi account starts with `1411` — a custom bank prefix inspired by the developer's birth date (14th November). The remaining 6 digits are randomly generated with collision checking.

Format:  1411XXXXXX
Example: 1411382947

### Transfer Identifiers
Send money to any VelociFi user using any of these identifiers:

Account Number:  1411382947
Phone Number:    08118729926
Email Address:   user@example.com
Transfer Tag:    @yel_lowBaby

### Fee Structure
Currency Exchange:  1.5% of exchange amount
Transfers:          1% of transfer amount
Minimum: ₦10
Maximum: ₦1,000

### Transfer Limits (Default)
Daily Limit:    ₦1,000,000
Single Limit:   ₦100,000

Admin can adjust limits per account.

---

## Paystack Test Cards

Use these cards to test wallet funding in test mode:

| Card | Number | Expiry | CVV | PIN | OTP |
|------|--------|--------|-----|-----|-----|
| Successful | 4084 0840 8408 4081 | Any future | 408 | 0000 | 123456 |
| Declined | 4084 0840 8408 4084 | Any future | 408 | - | - |

---

## Key Design Decisions

**Why manual rollback instead of MongoDB transactions?**
Mongoose 9 and MongoDB Atlas session management had compatibility conflicts during development. Manual rollback with explicit cleanup achieves the same atomicity guarantee with greater reliability.

**Why store balance snapshots on transactions?**
Financial dispute resolution requires knowing exact balances at the time of every transaction — not just current balances. This mirrors how real banks maintain immutable transaction records.

**Why two separate JWT secrets?**
If the access token secret is compromised, refresh tokens on a different secret remain safe. One breach doesn't automatically compromise both.

**Why `1411` as the account prefix?**
A personal touch — `14` is the developer's birth day, `11` is the birth month (November). Real banks like GTBank use similar prefixes to identify their institution.

**Why cache exchange rates for 30 minutes?**
Exchange rate APIs have request limits on free tiers. 30-minute caching balances rate freshness with API quota conservation. If the API fails, the cache serves as a fallback.

---

## Deployment

### Deploy to Render

1. Push your code to GitHub
2. Go to [render.com](https://render.com) → New → Web Service
3. Connect your GitHub repository
4. Configure:
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Environment:** Node
5. Add all environment variables from `.env` under the Environment tab
6. Change `NODE_ENV` to `production`
7. Change `CLIENT_URL` to your Render URL
8. Click Create Web Service

Every push to main triggers automatic redeployment.

---

## Author

**Olayinka Adedapo Abioye**
Backend Developer | Fintech Enthusiast

Building in public — sharing every struggle, breakthrough, and lesson learned on the journey to Full Stack.

- GitHub: [@Yel-lowBaby](https://github.com/Yel-lowBaby)
- LinkedIn: [Olayinka Adedapo Abioye](https://linkedin.com/in/olayinka-abioye)

---

## License

ISC

---

*Built with real-world architecture decisions, not tutorial shortcuts.*