import { randomBytes } from "node:crypto";

const configuredSecret = process.env.JWT_SECRET ?? process.env.SESSION_SECRET ?? "";
if (!configuredSecret) {
  console.warn("[AI Studio] JWT_SECRET not set — using ephemeral session secret");
}

export const ENV = {
  jwtSecret: configuredSecret || randomBytes(32).toString("hex"),
  sqlHost: process.env["SQL_HOST"] ?? "",
  sqlDbName: process.env["SQL_DB_NAME"] ?? "",
  isProduction: process.env["NODE_ENV"] === "production",
};
