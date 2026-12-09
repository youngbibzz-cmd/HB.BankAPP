# Harbor Banking Sandbox

A local demo banking app with a React interface, Express API, and MongoDB data store. It demonstrates authentication, wallet operations, simulated payments, loan applications, fixed deposits, and savings goals.

## Safety and scope

**This is a learning/demo project, not a real banking system.** It does not connect to a bank, card network, biller, lender, or payment processor. All deposits, withdrawals, transfers, and bill payments are simulated. Inter-bank transfers never leave the app. Loan applications are stored as pending examples and are not credit decisions. Fixed deposits return principal only and calculate no interest. Do not enter real credentials, account details, or financial data.

The demo uses a local development JWT secret and stores sandbox data in MongoDB. Before any real-world use, this would need a security review, regulated banking/payment integrations, legal/compliance work, identity verification, reconciliation, fraud controls, strong operational controls, and a production-grade database and secrets system.

The administrator account is seeded from `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` in the private root `.env`. Use a private password of at least 10 characters. Only authenticated admin accounts can review loan requests; approve and decline decisions change application status and never disburse money.

## Requirements

- Node.js 22.12 or newer
- A MongoDB Atlas cluster or local MongoDB replica set
- npm

## Run locally

In this folder, run:

```bash
npm install
npm run setup
npm run dev
```

Open **http://127.0.0.1:5173**. `npm run setup` creates or fills in the root `.env` with a fresh random JWT secret and a MongoDB URI placeholder, without overwriting existing settings. Open `.env` and set `MONGO_URI` to your own MongoDB connection string before running the backend. Keep `.env` private and do not commit it. The app uses MongoDB transactions, so use MongoDB Atlas or a replica-set enabled local MongoDB deployment.

The root `npm run dev` command starts the MongoDB-backed API and React/Vite frontend together. The API listens on `http://127.0.0.1:8081` and exposes `GET /api/health`; Vite proxies frontend `/api` requests to it. To make a production frontend build, run `npm run build`.

## Included functions

- Register and sign in with password hashing and expiring JWT sessions
- Simulated deposits and withdrawals, with balance checks and a transaction ledger
- Simulated inter-bank transfers; transfers between sandbox accounts credit the destination account, while external destinations are only recorded as simulations
- Simulated airtime, electricity, and betting-wallet bill payments
- Loan applications recorded as pending review, with no credit decision or disbursement
- Fixed deposits with 30, 90, 180, or 365 day terms; principal is released at maturity and no interest is calculated
- Savings goals with contributions and withdrawals
- Responsive dashboard, account number, recent activity, and status labels

## API overview

- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/me`
- `GET /api/dashboard`
- `POST /api/wallet/deposit`, `POST /api/wallet/withdraw`
- `POST /api/transfers`, `POST /api/bills/pay`, `POST /api/loans/apply`
- `POST /api/fixed-deposits`
- `POST /api/savings`, `POST /api/savings/:id/contributions`, `POST /api/savings/:id/withdrawals`

