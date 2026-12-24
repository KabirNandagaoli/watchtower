import "server-only";
import nodemailer from "nodemailer";

export type AuthEmail = { to: string; subject: string; text: string };

export async function sendAuthEmail({ to, subject, text }: AuthEmail): Promise<boolean> {
  const host = process.env.SMTP_HOST;
  if (!host) {
    if (process.env.NODE_ENV === "production") throw new Error("SMTP_HOST must be configured to send authentication email.");
    console.info(JSON.stringify({ timestamp: new Date().toISOString(), level: "info", event: "auth_email.dev_transport_unavailable" }));
    return false;
  }

  const transporter = nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT ?? 1025),
    secure: process.env.SMTP_SECURE === "true",
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD ?? "" } : undefined,
  });
  await transporter.sendMail({
    from: process.env.SMTP_FROM ?? "Watchtower <no-reply@watchtower.local>",
    to,
    subject,
    text,
  });
  return true;
}
