const nodemailer = require("nodemailer");
let transportFactory = createTransport;

function createTransport() {
  if (!process.env.SMTP_HOST) return null;
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
}

async function sendOtpEmail({ to, code }) {
  const transport = transportFactory();
  if (!transport) throw new Error("Email delivery is not configured.");
  await transport.sendMail({
    from: process.env.EMAIL_FROM || "Domus <no-reply@example.com>",
    to,
    subject: "Your Domus verification code",
    text: `Your Domus verification code is ${code}. It expires in 5 minutes.`,
  });
}

function setTransportFactory(factory) { transportFactory = factory || createTransport; }
module.exports = { sendOtpEmail, setTransportFactory };
