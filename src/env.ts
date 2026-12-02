export const API_BASE_URL = process.env.API_BASE_URL ?? "https://api.accsaber.com/v1";
export const DATABASE_PATH = process.env.DATABASE_PATH ?? "data/arbot.db";
export const WEBHOOK_URL = process.env.WEBHOOK_URL ?? "";
export const WEBHOOK_PORT = Number(process.env.WEBHOOK_PORT ?? 8787);

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} environment variable is required`);
  }
  return value;
}
