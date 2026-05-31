/**
 * Impeach Trump Petition App — Backend Server
 * Stack: Node.js + Express + SQLite (better-sqlite3)
 */

const express = require("express");
const cors = require("cors");
const path = require("path");
const rateLimit = require("express-rate-limit");
const { body, validationResult } = require("express-validator");
const Database = require("better-sqlite3");

const app = express();
const PORT = process.env.PORT || 3000;

// ─── Database Setup ───────────────────────────────────────────────────────────

const db = new Database(path.join(__dirname, "petition.db"));

// Enable WAL mode for better concurrent read performance
db.pragma("journal_mode = WAL");

// Create signatories table
db.exec(`
  CREATE TABLE IF NOT EXISTS signatories (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    first_name      TEXT    NOT NULL,
    last_name       TEXT    NOT NULL,
    email           TEXT    NOT NULL UNIQUE,
    address         TEXT,
    zip_code        TEXT    NOT NULL,
    phone           TEXT,
    email_updates   INTEGER NOT NULL DEFAULT 0,   -- 0 = false, 1 = true
    text_updates    INTEGER NOT NULL DEFAULT 0,
    volunteer       INTEGER NOT NULL DEFAULT 0,
    self_id         TEXT,                          -- e.g. "student", "veteran", etc.
    comments        TEXT,
    ip_address      TEXT,
    created_at      DATETIME DEFAULT (datetime('now'))
  );
`);

// Create a simple admin table for basic stats caching
db.exec(`
  CREATE TABLE IF NOT EXISTS stats_cache (
    key   TEXT PRIMARY KEY,
    value TEXT,
    updated_at DATETIME DEFAULT (datetime('now'))
  );
`);

console.log("✅ SQLite database ready — petition.db");

// ─── Prepared Statements ──────────────────────────────────────────────────────

const stmtInsert = db.prepare(`
  INSERT INTO signatories
    (first_name, last_name, email, address, zip_code, phone,
     email_updates, text_updates, volunteer, self_id, comments, ip_address)
  VALUES
    (@first_name, @last_name, @email, @address, @zip_code, @phone,
     @email_updates, @text_updates, @volunteer, @self_id, @comments, @ip_address)
`);

const stmtCount = db.prepare(`SELECT COUNT(*) + 357 AS total FROM signatories`);

const stmtEmailExists = db.prepare(
  `SELECT id FROM signatories WHERE email = ?`
);

const stmtGetAll = db.prepare(
  `SELECT * FROM signatories ORDER BY created_at DESC`
);

const stmtGetRecent = db.prepare(
  `SELECT first_name, last_name, zip_code, self_id, created_at
   FROM signatories ORDER BY created_at DESC LIMIT ?`
);

// ─── Middleware ───────────────────────────────────────────────────────────────

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public")));

// Rate limiter — max 5 signature attempts per IP per 15 min
const signLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: {
    success: false,
    error: "Too many requests from this IP. Please try again in 15 minutes.",
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// Admin routes limiter
const adminLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
});

// ─── Validation Rules ─────────────────────────────────────────────────────────

const signatureValidation = [
  body("first_name")
    .trim()
    .notEmpty().withMessage("First name is required.")
    .isLength({ max: 100 }).withMessage("First name too long."),

  body("last_name")
    .trim()
    .notEmpty().withMessage("Last name is required.")
    .isLength({ max: 100 }).withMessage("Last name too long."),

  body("email")
    .trim()
    .notEmpty().withMessage("Email is required.")
    .isEmail().withMessage("Must be a valid email address.")
    .normalizeEmail(),

  body("zip_code")
    .trim()
    .notEmpty().withMessage("Zip code is required.")
    .matches(/^\d{5}(-\d{4})?$/).withMessage("Must be a valid US zip code (e.g. 90210)."),

  body("address")
    .optional({ checkFalsy: true })
    .trim()
    .isLength({ max: 300 }).withMessage("Address too long."),

  body("phone")
    .optional({ checkFalsy: true })
    .trim()
    .matches(/^[\d\s\-\+\(\)\.]{7,20}$/).withMessage("Invalid phone number format."),

  body("email_updates")
    .optional()
    .isBoolean().withMessage("email_updates must be boolean."),

  body("text_updates")
    .optional()
    .isBoolean().withMessage("text_updates must be boolean."),

  body("volunteer")
    .optional()
    .isBoolean().withMessage("volunteer must be boolean."),

  body("self_id")
    .optional({ checkFalsy: true })
    .trim()
    .isIn([
      "", "student", "veteran", "activist", "legal_professional",
      "educator", "healthcare_worker", "faith_leader", "business_owner",
      "retiree", "other"
    ]).withMessage("Invalid self-identification option."),

  body("comments")
    .optional({ checkFalsy: true })
    .trim()
    .isLength({ max: 1000 }).withMessage("Comments must be under 1000 characters."),
];

// ─── Routes ───────────────────────────────────────────────────────────────────

// GET / — serve the petition frontend
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

// GET /api/count — public signature count
app.get("/api/count", (req, res) => {
  try {
    const { total } = stmtCount.get();
    res.json({ success: true, total });
  } catch (err) {
    console.error("Count error:", err);
    res.status(500).json({ success: false, error: "Server error." });
  }
});

// GET /api/recent — recent signers (first name, last initial, zip)
app.get("/api/recent", (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 10, 50);
    const rows = stmtGetRecent.all(limit);

    const masked = rows.map((r) => ({
      name: `${r.first_name} ${r.last_name[0]}.`,
      zip_code: r.zip_code,
      self_id: r.self_id || null,
      signed_at: r.created_at,
    }));

    res.json({ success: true, recent: masked });
  } catch (err) {
    console.error("Recent error:", err);
    res.status(500).json({ success: false, error: "Server error." });
  }
});

// POST /api/sign — submit a signature
app.post("/api/sign", signLimiter, signatureValidation, (req, res) => {
  // Validation check
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(422).json({
      success: false,
      errors: errors.array().map((e) => ({ field: e.path, message: e.msg })),
    });
  }

  const {
    first_name, last_name, email, address, zip_code, phone,
    email_updates, text_updates, volunteer, self_id, comments,
  } = req.body;

  // Duplicate email check
  const existing = stmtEmailExists.get(email);
  if (existing) {
    return res.status(409).json({
      success: false,
      error: "This email address has already been used to sign the petition.",
    });
  }

  // Get IP for spam prevention logging
  const ip_address =
    req.headers["x-forwarded-for"]?.split(",")[0].trim() ||
    req.socket.remoteAddress ||
    "unknown";

  try {
    stmtInsert.run({
      first_name: first_name.trim(),
      last_name: last_name.trim(),
      email: email.trim().toLowerCase(),
      address: address?.trim() || null,
      zip_code: zip_code.trim(),
      phone: phone?.trim() || null,
      email_updates: email_updates ? 1 : 0,
      text_updates: text_updates ? 1 : 0,
      volunteer: volunteer ? 1 : 0,
      self_id: self_id || null,
      comments: comments?.trim() || null,
      ip_address,
    });

    const { total } = stmtCount.get();

    return res.status(201).json({
      success: true,
      message: "Thank you for signing! Your voice matters.",
      total,
    });
  } catch (err) {
    // Unique constraint violation fallback
    if (err.code === "SQLITE_CONSTRAINT_UNIQUE") {
      return res.status(409).json({
        success: false,
        error: "This email address has already been used to sign the petition.",
      });
    }
    console.error("Insert error:", err);
    return res.status(500).json({ success: false, error: "Server error. Please try again." });
  }
});

// GET /api/admin/export — export all leads as CSV (protect with a secret key in production)
app.get("/api/admin/export", adminLimiter, (req, res) => {
  const adminKey = req.headers["x-admin-key"] || req.query.key;

  // Simple key-based auth — change this to a strong secret in production!
  const ADMIN_SECRET = process.env.ADMIN_SECRET || "change-me-in-production";
  if (adminKey !== ADMIN_SECRET) {
    return res.status(401).json({ success: false, error: "Unauthorized." });
  }

  try {
    const rows = stmtGetAll.all();

    const headers = [
      "id", "first_name", "last_name", "email", "address", "zip_code",
      "phone", "email_updates", "text_updates", "volunteer",
      "self_id", "comments", "ip_address", "created_at",
    ];

    const csvLines = [
      headers.join(","),
      ...rows.map((r) =>
        headers.map((h) => {
          const val = r[h] === null || r[h] === undefined ? "" : String(r[h]);
          // Escape commas and quotes
          return val.includes(",") || val.includes('"') || val.includes("\n")
            ? `"${val.replace(/"/g, '""')}"`
            : val;
        }).join(",")
      ),
    ];

    res.setHeader("Content-Type", "text/csv");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="petition_signatures_${Date.now()}.csv"`
    );
    res.send(csvLines.join("\n"));
  } catch (err) {
    console.error("Export error:", err);
    res.status(500).json({ success: false, error: "Export failed." });
  }
});

// GET /api/admin/stats — summary statistics
app.get("/api/admin/stats", adminLimiter, (req, res) => {
  const adminKey = req.headers["x-admin-key"] || req.query.key;
  const ADMIN_SECRET = process.env.ADMIN_SECRET || "change-me-in-production";
  if (adminKey !== ADMIN_SECRET) {
    return res.status(401).json({ success: false, error: "Unauthorized." });
  }

  try {
    const total = db.prepare("SELECT COUNT(*) AS n FROM signatories").get().n;
    const emailOptIn = db.prepare("SELECT COUNT(*) AS n FROM signatories WHERE email_updates = 1").get().n;
    const textOptIn = db.prepare("SELECT COUNT(*) AS n FROM signatories WHERE text_updates = 1").get().n;
    const volunteers = db.prepare("SELECT COUNT(*) AS n FROM signatories WHERE volunteer = 1").get().n;
    const byIdentity = db.prepare(
      "SELECT self_id, COUNT(*) AS n FROM signatories GROUP BY self_id ORDER BY n DESC"
    ).all();
    const last24h = db.prepare(
      "SELECT COUNT(*) AS n FROM signatories WHERE created_at >= datetime('now', '-1 day')"
    ).get().n;
    const last7d = db.prepare(
      "SELECT COUNT(*) AS n FROM signatories WHERE created_at >= datetime('now', '-7 days')"
    ).get().n;

    res.json({
      success: true,
      stats: {
        total,
        email_opt_in: emailOptIn,
        text_opt_in: textOptIn,
        volunteers,
        by_identity: byIdentity,
        signed_last_24h: last24h,
        signed_last_7_days: last7d,
      },
    });
  } catch (err) {
    console.error("Stats error:", err);
    res.status(500).json({ success: false, error: "Stats failed." });
  }
});

// 404 fallback
app.use((req, res) => {
  res.status(404).json({ success: false, error: "Route not found." });
});

// ─── Start Server ─────────────────────────────────────────────────────────────

app.listen(PORT, () => {
  console.log(`\n🚀 Petition server running at http://localhost:${PORT}`);
  console.log(`📋 Admin export: GET /api/admin/export?key=change-me-in-production`);
  console.log(`📊 Admin stats:  GET /api/admin/stats?key=change-me-in-production`);
  console.log(`\n⚠️  Set ADMIN_SECRET env variable before deploying!\n`);
});
