import { APP_NAME, UNIVERSITY_NAME } from "@/lib/config";

export type EmailContent = { subject: string; html: string; text: string };

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Every user-supplied value goes through this before it is placed in HTML. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch] ?? ch);
}

/**
 * The logo is loaded from the site the email links to (emails cannot use relative URLs), so it
 * also works in development. Without an absolute http(s) link the header shows the name only.
 */
function logoUrlFor(link: string): string | null {
  try {
    const { origin, protocol } = new URL(link);
    return protocol === "https:" || protocol === "http:" ? `${origin}/logo.png` : null;
  } catch {
    return null;
  }
}

function header(link: string): string {
  const logo = logoUrlFor(link);
  // Decorative image (alt=""): the name next to it is the text, and stays when images are blocked.
  const img = logo
    ? `<img src="${escapeHtml(logo)}" alt="" width="33" height="30" style="display:inline-block;vertical-align:middle;margin-right:8px;border:0">`
    : "";
  return `<p style="margin:0 0 20px;font-size:18px;font-weight:700;color:#02481e;line-height:30px">${img}<span style="vertical-align:middle">${escapeHtml(APP_NAME)}</span></p>`;
}

function layout(title: string, bodyHtml: string, link: string): string {
  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#f5f5f7;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:#1d1d1f">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px">
      <tr><td>
        ${header(link)}
        <h1 style="margin:0 0 16px;font-size:20px">${escapeHtml(title)}</h1>
        ${bodyHtml}
      </td></tr>
    </table>
  </body>
</html>`;
}

function button(url: string, label: string): string {
  return `<p style="margin:24px 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#0b5d2a;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600">${escapeHtml(label)}</a></p>
<p style="font-size:13px;color:#555">If the button does not work, paste this link into your browser:<br><span style="word-break:break-all">${escapeHtml(url)}</span></p>`;
}

/**
 * Account emails (confirm, reset, invite) look like a short personal letter: no picture, no button,
 * and the address in full, once. A picture, a big button and hidden links are what spam filters
 * know from phishing, and these emails must arrive. The HTML says exactly what the text says.
 */
function letter(subject: string, paragraphs: string[]): EmailContent {
  const html = paragraphs
    .map((p) => {
      const isLink = /^https?:\/\/\S+$/.test(p);
      const text = escapeHtml(p);
      return `<p>${isLink ? `<a href="${text}">${text}</a>` : text}</p>`;
    })
    .join("\n");
  return {
    subject,
    html: `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>${escapeHtml(subject)}</title></head>
  <body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1d1d1f">
${html}
  </body>
</html>`,
    text: paragraphs.join("\n\n"),
  };
}

const SIGNATURE = `${APP_NAME}, the online exam system of ${UNIVERSITY_NAME}`;

export function verificationEmail(input: { name: string; url: string }): EmailContent {
  return letter(`Confirm your ${APP_NAME} account`, [
    `Hi ${input.name},`,
    `You created an account on ${APP_NAME}. Open this link to confirm that this email address is yours. It works for 24 hours.`,
    input.url,
    "If you did not create an account, you can ignore this email.",
    SIGNATURE,
  ]);
}

export function passwordResetEmail(input: { name: string; url: string }): EmailContent {
  return letter(`Reset your ${APP_NAME} password`, [
    `Hi ${input.name},`,
    "You asked for a new password. Open this link to choose one. It works for 1 hour and only once.",
    input.url,
    "If you did not ask for this, you can ignore this email. Your password stays the same.",
    SIGNATURE,
  ]);
}

export function accountExistsEmail(input: {
  name: string;
  loginUrl: string;
  resetUrl: string;
}): EmailContent {
  return letter(`You already have a ${APP_NAME} account`, [
    `Hi ${input.name},`,
    `Someone, probably you, tried to create a new account on ${APP_NAME} with this email address. You already have one, so nothing has changed. Sign in here:`,
    input.loginUrl,
    "If you forgot your password, choose a new one here:",
    input.resetUrl,
    SIGNATURE,
  ]);
}

/** Generic notification email (exam assigned, exam starting soon, results available). */
export function notificationEmail(input: {
  name: string;
  title: string;
  body: string;
  url: string;
  cta: string;
}): EmailContent {
  const paragraphs = input.body
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => `<p style="margin:0 0 8px">${escapeHtml(line)}</p>`)
    .join("\n");
  const html = layout(
    input.title,
    `<p>Hi ${escapeHtml(input.name)},</p>
${paragraphs}
${button(input.url, input.cta)}
<p style="font-size:13px;color:#555">You get this email because you have an account on ${escapeHtml(APP_NAME)}.</p>`,
    input.url,
  );
  const text = `Hi ${input.name},\n\n${input.body}\n\n${input.cta}: ${input.url}`;
  return { subject: input.title, html, text };
}

/** An admin created an account; the link lets the person choose their password. */
export function inviteEmail(input: {
  name: string;
  role: string;
  invitedBy: string;
  url: string;
  days: number;
}): EmailContent {
  const days = `${input.days} day${input.days === 1 ? "" : "s"}`;
  return letter(`Your ${APP_NAME} account`, [
    `Hi ${input.name},`,
    `${input.invitedBy} created a ${input.role.toLowerCase()} account for you on ${APP_NAME}. Open this link to choose your password. It works for ${days} and only once.`,
    input.url,
    SIGNATURE,
  ]);
}
