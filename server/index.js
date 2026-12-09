require("dotenv").config({ path: require("node:path").join(__dirname, "..", ".env") });
const crypto = require("node:crypto");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { rateLimit } = require("express-rate-limit");
const { User, Account, Transaction, Loan, Bill, FixedDeposit, Savings, mongoose, connectDB } = require("./db");

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error("Missing or weak JWT_SECRET. Run `npm run setup` before starting the app.");
  process.exit(1);
}

const app = express();
const port = Number(process.env.PORT) || 8081;
const currency = process.env.CURRENCY || "USD";
const allowedOrigins = (process.env.CLIENT_ORIGIN || "http://127.0.0.1:5173")
  .split(",").map((origin) => origin.trim()).filter(Boolean);
const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const now = () => new Date();
const uid = () => crypto.randomUUID();
const safeUser = (row) => ({ id: String(row._id), fullName: row.fullName, email: row.email, accountNumber: row.accountNumber, role: row.role || "customer" });
const fail = (status, message) => Object.assign(new Error(message), { status });

app.disable("x-powered-by");
app.use(helmet());
app.use(cors({ origin: allowedOrigins }));
app.use(express.json({ limit: "20kb" }));
app.use("/api/auth", rateLimit({ windowMs: 15 * 60 * 1000, limit: 25, standardHeaders: "draft-8", legacyHeaders: false }));

function amountToCents(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) throw fail(400, "Enter an amount between 0.01 and 1,000,000.");
  return Math.round(amount * 100);
}

function auth(req, res, next) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, "");
  if (!token) return res.status(401).json({ message: "Sign in to continue." });
  try {
    req.userId = jwt.verify(token, process.env.JWT_SECRET, { issuer: "harbor-sandbox" }).sub;
    return next();
  } catch {
    return res.status(401).json({ message: "Your session expired. Please sign in again." });
  }
}

function roleOnly(role) {
  return (req, res, next) => User.findById(req.userId).select("role").lean().then((user) => {
    if (user?.role !== role) return res.status(403).json({ message: `${role === "admin" ? "Administrator" : "Customer"} access is required.` });
    return next();
  }).catch(next);
}

const adminOnly = roleOnly("admin");
const customerOnly = roleOnly("customer");

async function ensureAdminAccount() {
  const fullName = String(process.env.ADMIN_NAME || "").trim();
  const email = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const password = String(process.env.ADMIN_PASSWORD || "");
  if (fullName.length < 2 || fullName.length > 80 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 10 || password.length > 128) {
    throw new Error("Set a valid ADMIN_NAME, ADMIN_EMAIL, and 10–128 character ADMIN_PASSWORD in the backend .env.");
  }
  await User.updateMany({ role: { $exists: false } }, { $set: { role: "customer" } });
  const passwordHash = await bcrypt.hash(password, 12);
  const existing = await User.findOne({ email });
  if (existing) {
    existing.fullName = fullName;
    existing.passwordHash = passwordHash;
    existing.role = "admin";
    await existing.save();
    return;
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    const accountNumber = String(crypto.randomInt(1_000_000_000, 9_999_999_999));
    try {
      await User.create({ fullName, email, passwordHash, accountNumber, role: "admin" });
      return;
    } catch (error) {
      if (error.code !== 11000 || attempt === 4) throw error;
    }
  }
}

async function inMongoTransaction(work) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => { result = await work(session); });
    return result;
  } finally {
    await session.endSession();
  }
}

async function addTransaction({ userId, kind, amountCents, direction, description, counterparty = null, session }) {
  await Transaction.create([{ userId, kind, amountCents, direction, description, counterparty, status: "SIMULATED" }], { session });
}

async function debit(userId, amountCents, description, kind, counterparty = null, session) {
  const account = await Account.findOneAndUpdate(
    { userId, balanceCents: { $gte: amountCents } },
    { $inc: { balanceCents: -amountCents } },
    { new: true, session },
  );
  if (!account) throw fail(400, "Insufficient available balance.");
  await addTransaction({ userId, kind, amountCents, direction: "out", description, counterparty, session });
}

async function credit(userId, amountCents, description, kind, counterparty = null, session) {
  const account = await Account.findOneAndUpdate({ userId }, { $inc: { balanceCents: amountCents } }, { new: true, session });
  if (!account) throw fail(404, "Account not found.");
  await addTransaction({ userId, kind, amountCents, direction: "in", description, counterparty, session });
}

async function settleMatured(userId) {
  await inMongoTransaction(async (session) => {
    const matured = await FixedDeposit.find({ userId, status: "LOCKED", maturesAt: { $lte: now() } }).session(session).lean();
    for (const deposit of matured) {
      const changed = await FixedDeposit.updateOne({ _id: deposit._id, status: "LOCKED" }, { $set: { status: "MATURED" } }, { session });
      if (!changed.modifiedCount) continue;
      await credit(userId, deposit.principalCents, "Fixed deposit matured (principal returned)", "FIXED_DEPOSIT_MATURITY", null, session);
    }
  });
}

async function getDashboard(userId) {
  await settleMatured(userId);
  const [user, account, transactions, loans, deposits, savings] = await Promise.all([
    User.findById(userId).lean(),
    Account.findOne({ userId }).lean(),
    Transaction.find({ userId }).sort({ createdAt: -1 }).limit(30).lean(),
    Loan.find({ userId }).sort({ createdAt: -1 }).lean(),
    FixedDeposit.find({ userId }).sort({ openedAt: -1 }).lean(),
    Savings.find({ userId }).sort({ createdAt: -1 }).lean(),
  ]);
  if (!user || !account) throw fail(404, "Account not found.");
  return {
    user: safeUser(user), currency, balanceCents: account.balanceCents,
    transactions: transactions.map((row) => ({ id: String(row._id), kind: row.kind, amount_cents: row.amountCents, direction: row.direction, description: row.description, counterparty: row.counterparty, status: row.status, created_at: row.createdAt })),
    loans: loans.map((row) => ({ id: String(row._id), amount_cents: row.amountCents, purpose: row.purpose, term_months: row.termMonths, status: row.status, created_at: row.createdAt })),
    fixedDeposits: deposits.map((row) => ({ id: String(row._id), principal_cents: row.principalCents, term_days: row.termDays, opened_at: row.openedAt, matures_at: row.maturesAt, status: row.status })),
    savings: savings.map((row) => ({ id: String(row._id), name: row.name, target_cents: row.targetCents, saved_cents: row.savedCents, created_at: row.createdAt })),
  };
}

app.get("/api/health", (req, res) => res.json({ status: "ok", mode: "sandbox", database: mongoose.connection.readyState === 1 ? "connected" : "disconnected", currency }));

app.post("/api/auth/register", asyncRoute(async (req, res) => {
  const fullName = String(req.body.fullName || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (fullName.length < 2 || fullName.length > 80) throw fail(400, "Name must be 2–80 characters.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw fail(400, "Enter a valid email address.");
  if (password.length < 10 || password.length > 128) throw fail(400, "Password must be 10–128 characters.");
  const passwordHash = await bcrypt.hash(password, 12);
  let accountNumber;
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = String(crypto.randomInt(1_000_000_000, 9_999_999_999));
    if (!await User.exists({ accountNumber: candidate })) { accountNumber = candidate; break; }
  }
  if (!accountNumber) throw fail(500, "Could not create a unique account number.");
  const user = await inMongoTransaction(async (session) => {
    const [created] = await User.create([{ fullName, email, passwordHash, accountNumber }], { session });
    await Account.create([{ userId: created._id, balanceCents: 0 }], { session });
    return created;
  });
  const token = jwt.sign({}, process.env.JWT_SECRET, { subject: String(user._id), expiresIn: "2h", issuer: "harbor-sandbox" });
  res.status(201).json({ user: safeUser(user), token, message: "Sandbox account created." });
}));

app.post("/api/auth/login", asyncRoute(async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const user = await User.findOne({ email });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) throw fail(401, "Email or password is incorrect.");
  const token = jwt.sign({}, process.env.JWT_SECRET, { subject: String(user._id), expiresIn: "2h", issuer: "harbor-sandbox" });
  res.json({ user: safeUser(user), token, message: "Signed in." });
}));

app.get("/api/me", auth, asyncRoute(async (req, res) => {
  const user = await User.findById(req.userId).lean();
  if (!user) throw fail(404, "Account not found.");
  res.json({ user: safeUser(user) });
}));

async function getAdminLoans() {
  const rows = await Loan.find({}).populate("userId", "fullName email").sort({ createdAt: -1 }).lean();
  return rows.map((row) => ({
    id: String(row._id), amount_cents: row.amountCents, purpose: row.purpose,
    term_months: row.termMonths, status: row.status, created_at: row.createdAt,
    applicant: row.userId ? { fullName: row.userId.fullName, email: row.userId.email } : { fullName: "Unknown customer", email: "" },
  }));
}

app.get("/api/admin/loans", auth, adminOnly, asyncRoute(async (req, res) => {
  res.json({ loans: await getAdminLoans() });
}));

app.patch("/api/admin/loans/:id", auth, adminOnly, asyncRoute(async (req, res) => {
  const decision = String(req.body.decision || "").toUpperCase();
  if (!["APPROVED", "DECLINED"].includes(decision)) throw fail(400, "Choose approve or decline.");
  const loan = await Loan.findOneAndUpdate(
    { _id: req.params.id, status: "PENDING_REVIEW" },
    { $set: { status: decision } },
    { new: true, runValidators: true },
  );
  if (!loan) {
    const exists = await Loan.exists({ _id: req.params.id });
    if (!exists) throw fail(404, "Loan application not found.");
    throw fail(409, "This loan application has already been reviewed.");
  }
  res.json({ loans: await getAdminLoans(), notice: `Loan request ${decision.toLowerCase()}. No funds were disbursed.` });
}));

app.get("/api/dashboard", auth, customerOnly, asyncRoute(async (req, res) => res.json(await getDashboard(req.userId))));

app.post("/api/wallet/deposit", auth, customerOnly, asyncRoute(async (req, res) => {
  const amountCents = amountToCents(req.body.amount);
  await inMongoTransaction((session) => credit(req.userId, amountCents, "Demo wallet deposit", "DEPOSIT", "Sandbox funding", session));
  res.json(await getDashboard(req.userId));
}));

app.post("/api/wallet/withdraw", auth, customerOnly, asyncRoute(async (req, res) => {
  const amountCents = amountToCents(req.body.amount);
  await inMongoTransaction((session) => debit(req.userId, amountCents, "Demo cash withdrawal", "WITHDRAWAL", null, session));
  res.json(await getDashboard(req.userId));
}));

app.post("/api/transfers", auth, customerOnly, asyncRoute(async (req, res) => {
  const bankName = String(req.body.bankName || "").trim();
  const accountNumber = String(req.body.accountNumber || "").replace(/\s/g, "");
  const recipientName = String(req.body.recipientName || "").trim();
  const amountCents = amountToCents(req.body.amount);
  if (bankName.length < 2 || bankName.length > 80) throw fail(400, "Enter the destination bank name.");
  if (!/^\d{8,16}$/.test(accountNumber)) throw fail(400, "Account number must contain 8–16 digits.");
  if (recipientName.length < 2 || recipientName.length > 80) throw fail(400, "Enter the recipient name.");
  await inMongoTransaction(async (session) => {
    const localRecipient = await User.findOne({ accountNumber }).select("_id").session(session).lean();
    if (String(localRecipient?._id) === String(req.userId)) throw fail(400, "Choose a different destination account.");
    await debit(req.userId, amountCents, `Sandbox transfer to ${recipientName} (${bankName})`, "TRANSFER", `${bankName} ••••${accountNumber.slice(-4)}`, session);
    if (localRecipient) await credit(localRecipient._id, amountCents, "Sandbox transfer received", "TRANSFER_IN", "Harbor sandbox", session);
  });
  res.json({ ...await getDashboard(req.userId), notice: "Transfer simulated in the sandbox; no bank network was contacted." });
}));

app.post("/api/bills/pay", auth, customerOnly, asyncRoute(async (req, res) => {
  const billType = String(req.body.billType || "");
  const provider = String(req.body.provider || "").trim();
  const recipient = String(req.body.recipient || "").trim();
  const amountCents = amountToCents(req.body.amount);
  if (!["airtime", "electricity", "betting", "tv"].includes(billType)) throw fail(400, "Choose airtime, electricity, TV, or betting.");
  if (provider.length < 2 || provider.length > 80) throw fail(400, "Enter a service provider.");
  if (recipient.length < 3 || recipient.length > 80) throw fail(400, "Enter a valid phone, meter, or betting account reference.");
  await inMongoTransaction(async (session) => {
    await debit(req.userId, amountCents, `Sandbox ${billType} payment — ${provider}`, "BILL_PAYMENT", `${billType}: ${recipient}`, session);
    await Bill.create([{ userId: req.userId, billType, provider, recipient, amountCents, status: "SIMULATED" }], { session });
  });
  res.json({ ...await getDashboard(req.userId), notice: "Bill payment simulated; no provider was contacted." });
}));

app.post("/api/loans/apply", auth, customerOnly, asyncRoute(async (req, res) => {
  const amountCents = amountToCents(req.body.amount);
  const purpose = String(req.body.purpose || "").trim();
  const termMonths = Number(req.body.termMonths);
  if (purpose.length < 5 || purpose.length > 300) throw fail(400, "Tell us briefly what the loan is for (5–300 characters).");
  if (![3, 6, 12, 24, 36].includes(termMonths)) throw fail(400, "Choose a listed repayment term.");
  if (await Loan.exists({ userId: req.userId, status: "PENDING_REVIEW" })) throw fail(409, "You already have a loan request waiting for review.");
  await Loan.create({ userId: req.userId, amountCents, purpose, termMonths, status: "PENDING_REVIEW" });
  res.json({ ...await getDashboard(req.userId), notice: "Loan application recorded as pending. No credit decision or disbursement is made in this sandbox." });
}));

app.post("/api/fixed-deposits", auth, customerOnly, asyncRoute(async (req, res) => {
  const amountCents = amountToCents(req.body.amount);
  const termDays = Number(req.body.termDays);
  if (![30, 90, 180, 365].includes(termDays)) throw fail(400, "Choose a 30, 90, 180, or 365 day term.");
  const openedAt = now();
  const maturesAt = new Date(openedAt.getTime() + termDays * 86400000);
  await inMongoTransaction(async (session) => {
    await debit(req.userId, amountCents, `Fixed deposit opened for ${termDays} days`, "FIXED_DEPOSIT", null, session);
    await FixedDeposit.create([{ userId: req.userId, principalCents: amountCents, termDays, openedAt, maturesAt, status: "LOCKED" }], { session });
  });
  res.json({ ...await getDashboard(req.userId), notice: "Fixed deposit opened. Principal returns at maturity; this demo calculates no interest." });
}));

app.post("/api/savings", auth, customerOnly, asyncRoute(async (req, res) => {
  const name = String(req.body.name || "").trim();
  const targetCents = amountToCents(req.body.targetAmount);
  const initialAmount = Number(req.body.initialAmount || 0);
  if (!Number.isFinite(initialAmount) || initialAmount < 0) throw fail(400, "Enter a valid starting contribution.");
  const initialCents = initialAmount > 0 ? amountToCents(initialAmount) : 0;
  if (name.length < 2 || name.length > 80) throw fail(400, "Savings goal name must be 2–80 characters.");
  if (initialCents > targetCents) throw fail(400, "Your starting contribution cannot exceed the savings target.");
  await inMongoTransaction(async (session) => {
    if (initialCents) await debit(req.userId, initialCents, `Saved toward ${name}`, "SAVINGS", null, session);
    await Savings.create([{ userId: req.userId, name, targetCents, savedCents: initialCents }], { session });
  });
  res.json(await getDashboard(req.userId));
}));

app.post("/api/savings/:id/contributions", auth, customerOnly, asyncRoute(async (req, res) => {
  const amountCents = amountToCents(req.body.amount);
  const goal = await Savings.findOne({ _id: req.params.id, userId: req.userId });
  if (!goal) throw fail(404, "Savings goal not found.");
  await inMongoTransaction(async (session) => {
    await debit(req.userId, amountCents, `Saved toward ${goal.name}`, "SAVINGS", null, session);
    await Savings.updateOne({ _id: goal._id, userId: req.userId }, { $inc: { savedCents: amountCents } }, { session });
  });
  res.json(await getDashboard(req.userId));
}));

app.post("/api/savings/:id/withdrawals", auth, customerOnly, asyncRoute(async (req, res) => {
  const amountCents = amountToCents(req.body.amount);
  const goal = await Savings.findOne({ _id: req.params.id, userId: req.userId }).lean();
  if (!goal) throw fail(404, "Savings goal not found.");
  await inMongoTransaction(async (session) => {
    const changed = await Savings.updateOne({ _id: goal._id, userId: req.userId, savedCents: { $gte: amountCents } }, { $inc: { savedCents: -amountCents } }, { session });
    if (!changed.modifiedCount) throw fail(400, "That savings goal does not have enough saved.");
    await credit(req.userId, amountCents, `Withdrawn from ${goal.name}`, "SAVINGS_WITHDRAWAL", null, session);
  });
  res.json(await getDashboard(req.userId));
}));

app.use((req, res) => res.status(404).json({ message: "Endpoint not found." }));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = Number(err.status) || (err.code === 11000 ? 409 : (err.name === "CastError" ? 400 : 500));
  if (status >= 500) console.error(err);
  const message = err.code === 11000
    ? "An account with that email or account number already exists."
    : (status >= 500 ? "The request could not be completed." : err.message);
  res.status(status).json({ message });
});

async function start() {
  await connectDB();
  await ensureAdminAccount();
  app.listen(port, "127.0.0.1", () => console.log(`Harbor sandbox API connected to MongoDB and listening at http://127.0.0.1:${port}`));
}

start().catch((err) => {
  const message = /bad auth|authentication failed/i.test(err.message)
    ? "MongoDB rejected the credentials. Check the MONGO_URI username and password, and URL-encode reserved characters."
    : err.message;
  console.error(`MongoDB connection failed: ${message}`);
  process.exit(1);
});
