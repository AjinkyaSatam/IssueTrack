# Email setup for IssueTrack

## What the app does

- Email + password signs the user in and queues a notification email with the time and sign-in method.
- Forgot password sends a six-digit email code. Entering it signs the user in without changing their password.
- Codes expire in 10 minutes, work once, and lock after five incorrect attempts. Wait 60 seconds between resends. Only the newest issued code works.
- Sign-in notifications are sent only after full authentication. An account that already enabled authenticator MFA must still complete that step.

Google login is removed from the interface. No Google OAuth client ID or client secret is needed.

## Test today without credentials

```powershell
docker compose up -d --wait db mail
npm run db:deploy
npm run dev
```

Open http://localhost:5173 and register with a test email address. Open http://localhost:8025 to see its sign-in email. Sign out, click Forgot password, enter that email, and read the code in Mailpit. Return to IssueTrack and enter it to sign in. A new sign-in notification follows.

Mailpit is a local test inbox. It does not deliver to Gmail, Outlook or any real client mailbox.

## Send real emails without buying a domain

For this small project, use Gmail SMTP with a dedicated app password. Google requires 2-Step Verification on the **sender's Google account** to create an app password; this is separate from IssueTrack's optional MFA. Some managed or restricted Google accounts do not offer app passwords. See [Google's app-password instructions](https://support.google.com/accounts/answer/185833).

1. Choose the Gmail account that will send the app's emails.
2. In its Google Account security settings, enable 2-Step Verification and create an app password named IssueTrack. Complete these account-security steps yourself.
3. Edit the existing ignored `apps/api/.env` locally, or the API service's environment settings after deployment. Preserve DATABASE_URL, JWT_SECRET and encryption keys. Set:

```dotenv
EMAIL_PROVIDER=smtp
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-sender@gmail.com
SMTP_PASS=YOUR_APP_PASSWORD
MAIL_FROM=IssueTrack <your-sender@gmail.com>
```

Use the generated app password, not the normal Google password. Keep it private and enter its characters without display spaces. SMTP_SECURE=false on port 587 means STARTTLS, not an unencrypted production connection. The app requires TLS in production. See [Google's SMTP reference](https://developers.google.com/workspace/gmail/imap/imap-smtp).

4. Restart/redeploy the API. Register/sign in using a real recipient email, then test Forgot password and the code. Check spam if needed. The queue worker normally picks up messages within five seconds.

Gmail SMTP can be used after deployment only if the host permits outbound SMTP. [Render's free web services block ports 25, 465 and 587](https://render.com/docs/free#outbound-port-restrictions); choose a plan/host that permits port 587. This setup suits a small project; sending quotas and inbox placement remain subject to the provider.

## HTTPS email with a custom domain later

The app also supports Resend over HTTPS, which avoids outbound SMTP-port restrictions. To send to arbitrary client addresses, first [verify a domain you control in Resend](https://resend.com/docs/dashboard/domains/introduction). A Vercel/Render default subdomain is not a sending domain whose DNS you control.

```dotenv
EMAIL_PROVIDER=resend
RESEND_API_KEY=YOUR_PRIVATE_RESEND_KEY
MAIL_FROM=IssueTrack <noreply@YOUR-VERIFIED-DOMAIN>
```

Set these on the API and restart it. The same notification, OTP and invitation code works with either provider. Resend's default test sender is restricted; do not treat it as production email for arbitrary users.

## Hosting values

Set APP_URL to the public frontend HTTPS URL and WEB_ORIGIN to that exact origin on the API. Set VITE_API_URL to the public API URL ending in `/api` on the frontend. The Render Blueprint includes Gmail SMTP settings and prompts for SMTP_USER, SMTP_PASS and MAIL_FROM. Keep MAIL_ENCRYPTION_KEY stable for pending emails, and do not disable the mail worker in production.

The API encrypts queued email bodies, clears them after successful/failed delivery, and retries temporary delivery failures. Provider acceptance is recorded as SENT; it does not prove inbox delivery. If a code expires during a long outage, request another after service is restored.
