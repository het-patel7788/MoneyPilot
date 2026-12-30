# MoneyPilot — Multi-Wallet Personal Finance & Investment Tracker

**MoneyPilot** is a full-stack personal finance web application built with React, Node.js, Express, and MongoDB Atlas. It tracks cash flow across multiple wallets, manages complex investment lifecycles (partial exits, rollovers, write-offs, and rollback snapshots), attaches cloud-hosted receipts, and renders interactive SVG analytics—deployed live on Vercel.

[![Live Demo](https://img.shields.io/badge/Live_Demo-moneypilot--pi--ten.vercel.app-10b981?style=flat-square&logo=vercel&logoColor=white)](https://moneypilot-pi-ten.vercel.app)
![React](https://img.shields.io/badge/React-Vite-61DAFB?style=flat-square&logo=react&logoColor=black)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-38B2AC?style=flat-square&logo=tailwind-css&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-Express-339933?style=flat-square&logo=node.js&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-Atlas-47A248?style=flat-square&logo=mongodb&logoColor=white)
![Clerk](https://img.shields.io/badge/Auth-Clerk-6C47FF?style=flat-square&logo=clerk&logoColor=white)
![Cloudinary](https://img.shields.io/badge/Storage-Cloudinary-3448C5?style=flat-square&logo=cloudinary&logoColor=white)

> **Guest Preview Available:** Open the [live app](https://moneypilot-pi-ten.vercel.app) to explore the dashboard and analytics immediately, or sign in to create wallets, log transactions, and upload receipts.

---

## Key Features

* **Multi-Wallet Command Center:** Combined Home overview alongside dedicated **Personal**, **Business**, and **Travel** wallets, plus support for custom wallets (create, rename, and cascade-delete with automatic receipt cleanup).
* **Full Investment Lifecycle Engine:** Track active and closed investments with optional wallet-cash deduction (`Transfer` linking), **partial exits with automatic rollovers**, total-loss write-offs, exit editing, and one-click undo backed by a 1-slot **Previous History** snapshot.
* **Custom Responsive SVG Analytics:** Zero-dependency responsive SVG charts built with `ResizeObserver` supporting **In vs Out** cash flow and **Wallet-vs-Wallet** comparisons across both **Line** and **Bar** views, with locale-aware compact axis formatting (e.g., `₹L` / `₹Cr` for INR, `k` / `M` globally).
* **Multi-Currency Support & `.txt` Exports:** Supports **INR** (default), **USD**, **EUR**, **JPY**, **RUB**, and **AED** with a guided first-time currency picker, safe ledger reset flow, and one-click `.txt` statement downloads (per wallet or across all wallets).
* **Direct-to-Cloud Receipt Attachments:** Upload JPG/PNG/WebP receipts directly from the browser to Cloudinary using backend-signed upload signatures, with in-app modal previews and automated cloud deletion when transactions or wallets are removed.
* **Mobile-First Experience:** Responsive layout with quick wallet navigation tabs, mobile drawer menu, searchable/filterable ledger, and an interactive **Quick Guide** modal.

---

## Engineering & Security Highlights

* **Authentication & IDOR Protection:** Every protected endpoint validates Clerk JWTs via `@clerk/express` (`requireApiAuth`) and scopes all MongoDB reads, updates, and deletes strictly by `req.userId`.
* **Per-User Storage Isolation:** `/api/upload/signature` signs uploads restricted to `finance-tracker-receipts/<userId>` and allowed image formats; controllers validate HTTPS Cloudinary URLs and folder ownership before saving or deleting.
* **Concurrency & Data Integrity:** Investment exits use atomic `findOneAndUpdate` status locking combined with MongoDB sessions (`runWithOptionalTransaction`) to prevent double-withdrawals and partial writes.
* **API Hardening:** Tiered `express-rate-limit` rules (`300/15m` general API, `30/15m` upload signing, `10/15m` currency reset), strict CORS origin allowlist, `1mb` JSON payload cap, reserved category/wallet-slug guards, amount ceilings, and security headers (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `COOP`).
* **Serverless & Frontend Performance:** Cached MongoDB Atlas connections for Vercel Express serverless functions, unthrottled `/api/health` diagnostics, Vite vendor chunk splitting (`manualChunks`), and `React.lazy()` code-splitting for heavy pages and modals.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React, Vite, Tailwind CSS, React Router, Axios, Framer Motion, Lucide Icons |
| **Backend** | Node.js, Express, Mongoose, `express-rate-limit`, CORS |
| **Database & Auth** | MongoDB Atlas, Clerk (`@clerk/clerk-react`, `@clerk/express`) |
| **Media & Deployment** | Cloudinary (signed direct uploads), Vercel (Static SPA + Serverless Express) |

---

## Project Structure

```text
MoneyPilot/
├── backend/
│   ├── config/          # Serverless-cached MongoDB Atlas connection (db.js)
│   ├── controllers/     # Transaction & investment lifecycle business logic
│   ├── middleware/      # Clerk JWT verification (auth.js)
│   ├── models/          # Mongoose schemas (Transaction, Wallet, UserPreference)
│   ├── routes/          # REST API routes (transaction, stats, wallet, preference, upload)
│   ├── utils/           # Cloudinary signing/cleanup, currency, wallet & ledger helpers
│   └── server.js        # Express app entry, security headers, CORS & rate limiters
└── frontend/
    ├── public/          # Static assets & robots.txt
    ├── src/
    │   ├── api/         # Authenticated Axios hook with Clerk token injection
    │   ├── components/  # Analytics, transactions, investments, layout & common modals
    │   ├── context/     # WalletContext & CurrencyContext providers
    │   ├── pages/       # Dashboard & lazy-loaded InvestmentDetails hub
    │   └── utils/       # Ledger grouping helpers & .txt statement exporter
    ├── vercel.json      # SPA rewrites & frontend security headers
    └── vite.config.js   # Vite + Tailwind config with vendor chunk splitting
```

---

## API Overview

| Endpoint | Auth | Description |
| :--- | :--- | :--- |
| `GET /api/health` | Public | Health check & MongoDB Atlas connection status |
| `GET /api/stats?wallet=...` | Private | Computed net worth, cash balance, invested assets & sorted ledger |
| `GET/POST/PUT/DELETE /api/transaction` | Private | Full CRUD for income, expenses, investments & linked transfers |
| `GET/POST/PUT/DELETE /api/transaction/investment/...` | Private | Investment family tree, exits/rollovers, edits, undo & cascade delete |
| `GET/POST/PUT/DELETE /api/wallets` | Private | Auto-seeded default wallets & custom wallet management |
| `GET/PUT/POST /api/preferences` | Private | Currency configuration & verified account reset flow |
| `GET /api/upload/signature` | Private | Generates user-scoped Cloudinary upload signature |

---

## Local Development Setup

### 1. Clone the repository

```bash
git clone [https://github.com/het-patel7788/MoneyPilot.git](https://github.com/het-patel7788/MoneyPilot.git)
cd MoneyPilot
```

### 2. Configure & run the Backend

```bash
cd backend
npm install
```

Create `backend/.env`:

```env
PORT=5000
MONGO_URI=your_mongodb_atlas_connection_string
CLIENT_URL=http://localhost:5173
CLERK_PUBLISHABLE_KEY=your_clerk_publishable_key
CLERK_SECRET_KEY=your_clerk_secret_key
CLOUD_NAME=your_cloudinary_cloud_name
CLOUD_API_KEY=your_cloudinary_api_key
CLOUD_API_SECRET=your_cloudinary_api_secret
```

Start the API server:

```bash
npm run dev
```

### 3. Configure & run the Frontend

```bash
cd ../frontend
npm install
```

Create `frontend/.env`:

```env
VITE_API_URL=http://localhost:5000
VITE_CLERK_PUBLISHABLE_KEY=your_clerk_publishable_key
```

Start the Vite dev server:

```bash
npm run dev
```

---

## Author

Built by **Het Patel** — [GitHub](https://github.com/het-patel7788)