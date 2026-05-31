# 📜 Impeach Trump — Petition App

A full-stack petition lead-capture app built with **Node.js + Express + SQLite**.

---

## 🚀 Quick Start

### 1. Prerequisites
- [Node.js](https://nodejs.org/) v18 or later
- npm (comes with Node)

### 2. Install dependencies
```bash
cd petition-app
npm install
```

### 3. Set your admin secret (optional but recommended)
Create a `.env` file or export an environment variable:
```bash
# Windows (PowerShell)
$env:ADMIN_SECRET="your-super-secret-key-here"

# Mac / Linux
export ADMIN_SECRET="your-super-secret-key-here"
```

### 4. Start the server
```bash
# Production
npm start

# Development (auto-restart on file changes)
npm run dev
```

The app will be live at: **http://localhost:3000**

---

## 📁 Project Structure

```
petition-app/
├── server.js           ← Express backend + all API routes
├── petition.db         ← SQLite database (auto-created on first run)
├── package.json
├── .env                ← Your secrets (don't commit this!)
└── public/
    └── index.html      ← Petition frontend
```

---

## 🔌 API Endpoints

| Method | Route | Description |
|--------|-------|-------------|
| `GET`  | `/`   | Serves the petition frontend |
| `GET`  | `/api/count` | Returns total signature count |
| `GET`  | `/api/recent?limit=10` | Returns recent signers (anonymized) |
| `POST` | `/api/sign` | Submit a new signature |
| `GET`  | `/api/admin/export?key=SECRET` | Download all leads as CSV |
| `GET`  | `/api/admin/stats?key=SECRET` | View summary statistics |

### POST /api/sign — Request Body (JSON)

```json
{
  "first_name":    "Jane",
  "last_name":     "Doe",
  "email":         "jane@example.com",
  "address":       "123 Main St",          // optional
  "zip_code":      "90210",
  "phone":         "555-867-5309",         // optional
  "self_id":       "student",             // optional (see allowed values below)
  "comments":      "I stand for justice", // optional, max 1000 chars
  "email_updates": true,
  "text_updates":  false,
  "volunteer":     false
}
```

**Allowed `self_id` values:**
`student`, `veteran`, `activist`, `legal_professional`, `educator`,
`healthcare_worker`, `faith_leader`, `business_owner`, `retiree`, `other`

---

## 📥 Exporting Leads

Download a CSV of all signatories:

```
http://localhost:3000/api/admin/export?key=change-me-in-production
```

Or via curl:
```bash
curl -H "x-admin-key: your-secret" http://localhost:3000/api/admin/export -o leads.csv
```

---

## 📊 Viewing Stats

```
http://localhost:3000/api/admin/stats?key=change-me-in-production
```

Returns JSON with:
- Total signatures
- Email / text opt-ins
- Volunteer sign-ups
- Breakdown by self-identification
- Signatures in last 24h / 7 days

---

## 🛡️ Security Features

- **Rate limiting** — Max 5 signature attempts per IP per 15 minutes
- **Input validation** — All fields validated server-side with `express-validator`
- **Duplicate prevention** — Email uniqueness enforced at DB level
- **Admin key auth** — Export and stats routes require a secret key
- **XSS prevention** — All user input escaped before rendering

---

## 🌐 Deploying to Production

### Option A — Railway / Render / Fly.io
1. Push code to GitHub
2. Connect to Railway/Render/Fly
3. Set `ADMIN_SECRET` as an environment variable
4. Deploy — SQLite file persists on the volume

### Option B — VPS (DigitalOcean / Linode)
```bash
# Install pm2 for process management
npm install -g pm2
ADMIN_SECRET="your-secret" pm2 start server.js --name petition
pm2 save
pm2 startup
```

Then point Nginx to `localhost:3000`.

---

## ⚠️ Important Notes

- **Change the `ADMIN_SECRET`** before going live — default is `change-me-in-production`
- Back up `petition.db` regularly (it's just a file — easy to copy)
- For high traffic (10k+ daily signatures), consider migrating to PostgreSQL
