const BREVO_TRANSACTIONAL_EMAIL_URL = 'https://api.brevo.com/v3/smtp/email';
const DEFAULT_EMAIL_ATTEMPTS = 2;

function isBrevoConfigured() {
  return Boolean(
    process.env.BREVO_API_KEY &&
      process.env.BREVO_API_KEY !== 'your-brevo-api-key' &&
      process.env.BREVO_SENDER_EMAIL &&
      process.env.BREVO_SENDER_EMAIL !== 'verified-sender@example.com'
  );
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function buildWelcomeEmail(user) {
  const appUrl = process.env.CLIENT_URL || 'http://localhost:5173';
  const firstName = user.full_name?.split(' ')[0] || 'there';
  const safeFirstName = escapeHtml(firstName);

  return {
    subject: 'Welcome to Trash2Cash',
    htmlContent: `
      <!doctype html>
      <html>
        <body style="margin:0;background:#10130f;color:#f6fbf4;font-family:Arial,sans-serif;">
          <div style="max-width:620px;margin:0 auto;padding:32px 20px;">
            <div style="background:#1c221c;border:1px solid rgba(255,255,255,.14);border-radius:12px;padding:28px;">
              <h1 style="margin:0 0 14px;font-size:28px;color:#63d471;">Welcome, ${safeFirstName}!</h1>
              <p style="margin:0 0 16px;line-height:1.7;color:#d8e5d6;">
                Your Trash2Cash account is ready. You can now book pickups, submit recyclable bags, earn points, and track your environmental impact.
              </p>
              <a href="${appUrl}" style="display:inline-block;margin-top:8px;padding:12px 18px;border-radius:8px;background:linear-gradient(135deg,#63d471,#23c7bd);color:#07100a;text-decoration:none;font-weight:700;">
                Open Trash2Cash
              </a>
            </div>
          </div>
        </body>
      </html>
    `,
    textContent: `Welcome, ${firstName}! Your Trash2Cash account is ready. Open Trash2Cash: ${appUrl}`
  };
}

async function postBrevoEmail(body, headers) {
  const response = await fetch(BREVO_TRANSACTIONAL_EMAIL_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    const responseText = await response.text();
    if (response.status === 401 && responseText.includes('authorised_ips')) {
      throw new Error(
        `Brevo rejected this server IP. Add the IP shown by Brevo to Security > Authorised IPs. Details: ${responseText}`
      );
    }

    throw new Error(`Brevo email failed with ${response.status}: ${responseText}`);
  }

  return response.json();
}

function shouldRetry(error) {
  return /Brevo email failed with (429|5\d\d)/.test(error.message);
}

export async function sendWelcomeEmail(user, options = {}) {
  if (!isBrevoConfigured()) {
    console.warn('Brevo email skipped: BREVO_API_KEY and BREVO_SENDER_EMAIL must be configured.');
    return null;
  }

  if (!user?.email) {
    throw new Error('Welcome email cannot be sent because the user email is missing.');
  }

  const email = buildWelcomeEmail(user);
  const headers = {
    accept: 'application/json',
    'api-key': process.env.BREVO_API_KEY,
    'content-type': 'application/json'
  };

  const body = {
    sender: {
      name: process.env.BREVO_SENDER_NAME || 'Trash2Cash',
      email: process.env.BREVO_SENDER_EMAIL
    },
    to: [
      {
        email: user.email,
        name: user.full_name
      }
    ],
    subject: email.subject,
    htmlContent: email.htmlContent,
    textContent: email.textContent,
    tags: ['welcome-email', 'registration']
  };

  if (process.env.BREVO_SANDBOX === 'true') {
    headers['X-Sib-Sandbox'] = 'drop';
  }

  const attempts = Number.isInteger(options.attempts) ? options.attempts : DEFAULT_EMAIL_ATTEMPTS;
  let lastError;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await postBrevoEmail(body, headers);
    } catch (error) {
      lastError = error;
      if (attempt === attempts || !shouldRetry(error)) {
        throw error;
      }

      await new Promise((resolve) => {
        setTimeout(resolve, 500 * attempt);
      });
    }
  }

  throw lastError;
}
