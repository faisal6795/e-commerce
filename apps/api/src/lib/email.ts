import type { Env } from "../env"

type Mail = { to: string; subject: string; html: string; text: string }

/**
 * Brevo transactional email over REST. With no BREVO_API_KEY (local dev) the message is
 * printed instead, so the flows work before real credentials exist. Failures never throw:
 * an email outage must not fail registration or checkout.
 */
export async function sendEmail(env: Env, mail: Mail) {
  if (!env.BREVO_API_KEY || !env.EMAIL_FROM) {
    console.log(`[email:console] to=${mail.to} subject="${mail.subject}"\n${mail.text}`)
    return
  }
  try {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": env.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: { email: env.EMAIL_FROM, name: env.EMAIL_FROM_NAME ?? "Store" },
        to: [{ email: mail.to }],
        subject: mail.subject,
        htmlContent: mail.html,
        textContent: mail.text,
      }),
    })
    if (!res.ok) console.error(`[email] Brevo ${res.status}`)
  } catch (e) {
    console.error("[email] send failed", (e as Error).message)
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!)

function layout(storeName: string, heading: string, intro: string, cta: string, url: string, outro: string): Pick<Mail, "html" | "text"> {
  const html = `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;padding:24px">
<h2>${esc(heading)}</h2><p>${esc(intro)}</p>
<p><a href="${esc(url)}" style="display:inline-block;padding:12px 20px;background:#111;color:#fff;border-radius:8px;text-decoration:none">${esc(cta)}</a></p>
<p style="color:#666;font-size:13px">${esc(outro)}<br>If the button does not work, paste this link into your browser:<br>${esc(url)}</p>
<p style="color:#999;font-size:12px">${esc(storeName)}</p></div>`
  return { html, text: `${heading}\n\n${intro}\n\n${cta}: ${url}\n\n${outro}` }
}

export const emails = {
  verifyEmail: (store: string, name: string, url: string): Omit<Mail, "to"> => ({
    subject: `Confirm your email for ${store}`,
    ...layout(store, "Confirm your email", `Hi ${name}, confirm your email address to finish setting up your account.`, "Confirm email", url, "This link expires in 24 hours."),
  }),
  resetPassword: (store: string, name: string, url: string): Omit<Mail, "to"> => ({
    subject: `Reset your ${store} password`,
    ...layout(store, "Reset your password", `Hi ${name}, we received a request to reset your password.`, "Choose a new password", url, "This link expires in 1 hour. If you did not ask for this, you can ignore this email."),
  }),
  invite: (store: string, name: string, url: string): Omit<Mail, "to"> => ({
    subject: `You have been invited to manage ${store}`,
    ...layout(store, "Set up your admin account", `Hi ${name}, you have been invited to manage ${store}.`, "Set your password", url, "This invitation expires in 7 days."),
  }),
}
