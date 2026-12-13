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
  orderConfirmation: (
    store: string,
    number: number,
    items: { title: string; qty: number; line: string }[],
    t: { subtotal: string; shipping: string; total: string; discount: string | null; address: { fullName: string; line1: string; line2?: string; city: string; state: string; postalCode: string } },
  ): Omit<Mail, "to"> => {
    const a = t.address
    const addr = [a.fullName, a.line1, a.line2, `${a.city}, ${a.state} ${a.postalCode}`].filter(Boolean).join(", ")
    const rows = items.map((i) => `<tr><td style="padding:4px 0">${esc(i.title)} × ${i.qty}</td><td style="text-align:right">${esc(i.line)}</td></tr>`).join("")
    const html = `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;padding:24px"><h2>Thanks for your order #${number}</h2>
<p>We have received your payment and are getting your order ready.</p><table style="width:100%;border-collapse:collapse">${rows}
<tr><td style="padding-top:8px;border-top:1px solid #ddd">Subtotal</td><td style="text-align:right;border-top:1px solid #ddd">${esc(t.subtotal)}</td></tr>
${t.discount ? `<tr><td>Discount</td><td style="text-align:right">-${esc(t.discount)}</td></tr>` : ""}
<tr><td>Shipping</td><td style="text-align:right">${esc(t.shipping)}</td></tr>
<tr><td><strong>Total (incl. taxes)</strong></td><td style="text-align:right"><strong>${esc(t.total)}</strong></td></tr></table>
<p style="color:#666">Shipping to: ${esc(addr)}</p><p style="color:#999;font-size:12px">${esc(store)}</p></div>`
    const text = `Thanks for your order #${number}\n\n${items.map((i) => `${i.title} x ${i.qty}  ${i.line}`).join("\n")}\n\nSubtotal ${t.subtotal}\n${t.discount ? `Discount -${t.discount}\n` : ""}Shipping ${t.shipping}\nTotal ${t.total}\n\nShipping to: ${addr}\n${store}`
    return { subject: `Order #${number} confirmed`, html, text }
  },
  refundNeeded: (number: number, paymentId: string): Omit<Mail, "to"> => ({
    subject: `Action needed: refund payment for order #${number}`,
    html: `<p>A payment (<code>${esc(paymentId)}</code>) arrived after order #${number} had expired and its items sold out. Please refund it in the Razorpay dashboard and contact the customer.</p>`,
    text: `A payment (${paymentId}) arrived after order #${number} had expired and its items sold out. Please refund it in the Razorpay dashboard and contact the customer.`,
  }),
  orderShipped: (store: string, number: number, tracking: string): Omit<Mail, "to"> => ({
    subject: `Order #${number} has shipped`,
    html: `<p>Good news! Your order <strong>#${number}</strong> from ${esc(store)} is on its way.</p><p>Tracking number: <strong>${esc(tracking)}</strong></p>`,
    text: `Your order #${number} from ${store} is on its way. Tracking number: ${tracking}`,
  }),
  orderDelivered: (store: string, number: number): Omit<Mail, "to"> => ({
    subject: `Order #${number} was delivered`,
    html: `<p>Your order <strong>#${number}</strong> from ${esc(store)} has been delivered. We hope you enjoy it!</p>`,
    text: `Your order #${number} from ${store} has been delivered. We hope you enjoy it!`,
  }),
  lowStock: (store: string, items: { title: string; sku: string; stock: number }[]): Omit<Mail, "to"> => ({
    subject: `Low stock at ${store}`,
    html: `<p>These items are running low:</p><ul>${items.map((i) => `<li>${esc(i.title)} (${esc(i.sku)}): <strong>${i.stock}</strong> left</li>`).join("")}</ul>`,
    text: `These items are running low:\n${items.map((i) => `${i.title} (${i.sku}): ${i.stock} left`).join("\n")}`,
  }),
}
