const test = require("node:test");
const assert = require("node:assert/strict");

const { sendOtpEmail, setResendFactory } = require("../utils/email.js");

test("sendOtpEmail sends the OTP using Resend with the configured sender", async () => {
  const originalApiKey = process.env.RESEND_API_KEY;
  const originalEmailFrom = process.env.EMAIL_FROM;
  let capturedMessage;

  process.env.RESEND_API_KEY = "test-resend-key";
  process.env.EMAIL_FROM = "Domus Test <test@example.com>";

  setResendFactory(() => ({
    emails: {
      send: async (message) => {
        capturedMessage = message;
        return { data: { id: "test-email-id" }, error: null };
      },
    },
  }));

  try {
    const result = await sendOtpEmail({
      to: "guest@example.com",
      code: "123456",
    });

    assert.deepEqual(result, { id: "test-email-id" });
    assert.equal(capturedMessage.from, "Domus Test <test@example.com>");
    assert.equal(capturedMessage.to, "guest@example.com");
    assert.equal(capturedMessage.subject, "Your Domus verification code");
    assert.match(capturedMessage.text, /123456/);
    assert.match(capturedMessage.text, /5 minutes/);
  } finally {
    setResendFactory();

    if (originalApiKey === undefined) {
      delete process.env.RESEND_API_KEY;
    } else {
      process.env.RESEND_API_KEY = originalApiKey;
    }

    if (originalEmailFrom === undefined) {
      delete process.env.EMAIL_FROM;
    } else {
      process.env.EMAIL_FROM = originalEmailFrom;
    }
  }
});

test("sendOtpEmail throws when Resend rejects the email", async () => {
  const originalApiKey = process.env.RESEND_API_KEY;
  process.env.RESEND_API_KEY = "test-resend-key";

  setResendFactory(() => ({
    emails: {
      send: async () => ({
        data: null,
        error: { message: "Invalid recipient" },
      }),
    },
  }));

  try {
    await assert.rejects(
      sendOtpEmail({
        to: "invalid@example.com",
        code: "123456",
      }),
      /Resend email delivery failed: Invalid recipient/,
    );
  } finally {
    setResendFactory();

    if (originalApiKey === undefined) {
      delete process.env.RESEND_API_KEY;
    } else {
      process.env.RESEND_API_KEY = originalApiKey;
    }
  }
});

test("sendOtpEmail fails when RESEND_API_KEY is missing", async () => {
  const originalApiKey = process.env.RESEND_API_KEY;

  delete process.env.RESEND_API_KEY;
  setResendFactory();

  try {
    await assert.rejects(
      sendOtpEmail({
        to: "guest@example.com",
        code: "123456",
      }),
      /RESEND_API_KEY is missing/,
    );
  } finally {
    if (originalApiKey === undefined) {
      delete process.env.RESEND_API_KEY;
    } else {
      process.env.RESEND_API_KEY = originalApiKey;
    }
  }
});
