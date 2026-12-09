const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const envPath = path.join(__dirname, "..", ".env");
const existing = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "";
const values = {
  JWT_SECRET: crypto.randomBytes(48).toString("hex"),
  MONGO_URI: "mongodb+srv://<username>:<password>@<cluster-host>/harborSandbox?retryWrites=true&w=majority",
  PORT: "8081",
  CLIENT_ORIGIN: "http://127.0.0.1:5173",
  CURRENCY: "NGN",
  ADMIN_NAME: "young",
  ADMIN_EMAIL: "youngbibzz@gmail.com",
  ADMIN_PASSWORD: "",
};
const additions = Object.entries(values)
  .filter(([key]) => !new RegExp(`^${key}=`, "m").test(existing))
  .map(([key, value]) => `${key}=${value}`);

if (additions.length) {
  const separator = existing.length && !existing.endsWith("\n") ? "\n" : "";
  fs.writeFileSync(envPath, `${existing}${separator}${additions.join("\n")}\n`, { mode: 0o600 });
  console.log("Added missing app settings to the root .env without changing existing settings.");
} else {
  console.log("The root .env already has all app settings; nothing changed.");
}
console.log("Set MONGO_URI in .env to your MongoDB connection string before starting the app.");
console.log("Set a private 10–128 character ADMIN_PASSWORD in .env before starting the app.");
