const mongoose = require("mongoose");

const userSchema = new mongoose.Schema({
  fullName: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
  passwordHash: { type: String, required: true },
  accountNumber: { type: String, required: true, unique: true, index: true },
  role: { type: String, enum: ["customer", "admin"], default: "customer", required: true },
}, { timestamps: true });

const accountSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "BankUser", required: true, unique: true },
  balanceCents: { type: Number, required: true, default: 0, min: 0 },
}, { timestamps: true });

const transactionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "BankUser", required: true, index: true },
  kind: { type: String, required: true },
  amountCents: { type: Number, required: true, min: 1 },
  direction: { type: String, enum: ["in", "out"], required: true },
  description: { type: String, required: true },
  counterparty: { type: String, default: null },
  status: { type: String, default: "SIMULATED" },
}, { timestamps: true });
transactionSchema.index({ userId: 1, createdAt: -1 });

const loanSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "BankUser", required: true, index: true },
  amountCents: { type: Number, required: true, min: 1 },
  purpose: { type: String, required: true, maxlength: 300 },
  termMonths: { type: Number, required: true },
  status: { type: String, default: "PENDING_REVIEW" },
}, { timestamps: true });

const billSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "BankUser", required: true, index: true },
  billType: { type: String, enum: ["airtime", "electricity", "betting", "tv"], required: true },
  provider: { type: String, required: true, maxlength: 80 },
  recipient: { type: String, required: true, maxlength: 80 },
  amountCents: { type: Number, required: true, min: 1 },
  status: { type: String, default: "SIMULATED" },
}, { timestamps: true });

const fixedDepositSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "BankUser", required: true, index: true },
  principalCents: { type: Number, required: true, min: 1 },
  termDays: { type: Number, required: true, enum: [30, 90, 180, 365] },
  openedAt: { type: Date, required: true },
  maturesAt: { type: Date, required: true },
  status: { type: String, default: "LOCKED" },
}, { timestamps: true });
fixedDepositSchema.index({ userId: 1, status: 1, maturesAt: 1 });

const savingsSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "BankUser", required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  targetCents: { type: Number, required: true, min: 1 },
  savedCents: { type: Number, required: true, default: 0, min: 0 },
}, { timestamps: true });

const models = {
  User: mongoose.models.BankUser || mongoose.model("BankUser", userSchema),
  Account: mongoose.models.BankAccount || mongoose.model("BankAccount", accountSchema),
  Transaction: mongoose.models.BankTransaction || mongoose.model("BankTransaction", transactionSchema),
  Loan: mongoose.models.LoanApplication || mongoose.model("LoanApplication", loanSchema),
  Bill: mongoose.models.BillPayment || mongoose.model("BillPayment", billSchema),
  FixedDeposit: mongoose.models.FixedDeposit || mongoose.model("FixedDeposit", fixedDepositSchema),
  Savings: mongoose.models.SavingsGoal || mongoose.model("SavingsGoal", savingsSchema),
};

async function connectDB() {
  const uri = process.env.MONGO_URI?.trim();
  if (!uri || /<[^>]+>/.test(uri)) {
    throw new Error("Set MONGO_URI in the project root .env to your MongoDB connection string.");
  }
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 12000, autoIndex: true });
  return mongoose;
}

module.exports = { ...models, mongoose, connectDB };
