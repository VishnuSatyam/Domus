
const { Resend } = require("resend");

let resendFactory = createResendClient;

function createResendClient() {
  const apiKey = process.env.RESEND_API_KEY;

  if (!apiKey) {
    throw new Error("Email delivery is not configured: RESEND_API_KEY is missing.");
  }

  return new Resend(apiKey);
}

async function sendOtpEmail({ to, code }) {
  const resend = resendFactory();

  const { data, error } = await resend.emails.send({
    from: process.env.EMAIL_FROM || "Domus <onboarding@resend.dev>",
    to,
    subject: "Your Domus verification code",
    text: `Your Domus verification code is ${code}. It expires in 5 minutes.`,
  });

  if (error) {
    throw new Error(`Resend email delivery failed: ${error.message}`);
  }

  return data;
}

function setResendFactory(factory) {
  resendFactory = factory || createResendClient;
}

module.exports = { sendOtpEmail, setResendFactory };
