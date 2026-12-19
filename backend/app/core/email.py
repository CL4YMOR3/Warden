import html
import logging
import httpx
from app.core.config import settings

logger = logging.getLogger("warden.email")


def is_email_configured() -> bool:
    return bool((settings.BREVO_API_KEY or "").strip() and (settings.EMAIL_FROM or "").strip())


def render_code_email(
    title: str,
    intro: str,
    code: str,
    cta_label: str | None = None,
    cta_url: str | None = None,
    expires_minutes: int = 15,
) -> str:
    safe_title = html.escape(title)
    safe_intro = html.escape(intro)
    safe_code = html.escape(code)
    app_name = html.escape((settings.EMAIL_FROM_NAME or settings.APP_NAME or "Warden").strip())
    cta_block = ""
    if cta_label and cta_url:
        safe_cta = html.escape(cta_label)
        safe_url = html.escape(cta_url)
        cta_block = (
            f"<p style='margin:20px 0 10px;'>"
            f"<a href='{safe_url}' style='display:inline-block;padding:11px 20px;background:#0f172a;color:#ffffff;"
            f"text-decoration:none;border-radius:10px;font-weight:600;font-size:14px;'>{safe_cta}</a></p>"
            f"<p style='font-size:12px;color:#64748b;word-break:break-all;'>Or open this link: <a href='{safe_url}'>{safe_url}</a></p>"
        )
    return (
        "<div style='font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;max-width:520px;"
        "margin:0 auto;padding:28px 24px;background:#ffffff;color:#0f172a;border:1px solid #e2e8f0;border-radius:16px;'>"
        f"<div style='font-size:13px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#475569;'>{app_name}</div>"
        f"<h2 style='margin:8px 0 12px;font-size:20px;line-height:1.3;'>{safe_title}</h2>"
        f"<p style='margin:0 0 18px;font-size:14px;line-height:1.55;color:#334155;'>{safe_intro}</p>"
        "<div style='margin:16px 0;padding:16px 20px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:12px;"
        "text-align:center;'>"
        f"<div style='font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:30px;font-weight:700;"
        f"letter-spacing:8px;color:#0f172a;'>{safe_code}</div>"
        f"<div style='margin-top:6px;font-size:12px;color:#64748b;'>Expires in {expires_minutes} minutes</div>"
        "</div>"
        f"{cta_block}"
        "<p style='margin-top:20px;font-size:12px;color:#94a3b8;'>If you did not request this email, you can safely ignore it.</p>"
        "</div>"
    )


def render_invite_email(
    org_name: str,
    role_name: str,
    team_name: str,
    invite_url: str,
    expires_days: int = 7,
) -> str:
    safe_org = html.escape(org_name or settings.APP_NAME or "Warden")
    safe_role = html.escape(role_name)
    safe_team = html.escape(team_name)
    safe_url = html.escape(invite_url)
    return (
        "<div style='font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;max-width:520px;"
        "margin:0 auto;padding:28px 24px;background:#ffffff;color:#0f172a;border:1px solid #e2e8f0;border-radius:16px;'>"
        f"<div style='font-size:13px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#475569;'>{safe_org}</div>"
        f"<h2 style='margin:8px 0 12px;font-size:20px;line-height:1.3;'>You're invited to join {safe_org}</h2>"
        f"<p style='margin:0 0 18px;font-size:14px;line-height:1.55;color:#334155;'>"
        f"You have been invited as <strong>{safe_role}</strong> in the <strong>{safe_team}</strong> team on Warden.</p>"
        f"<p style='margin:20px 0 12px;'>"
        f"<a href='{safe_url}' style='display:inline-block;padding:12px 22px;background:#0f172a;color:#ffffff;"
        f"text-decoration:none;border-radius:10px;font-weight:600;font-size:14px;'>Accept invitation</a></p>"
        f"<p style='font-size:12px;color:#64748b;word-break:break-all;'>Direct link (valid for {expires_days} days): "
        f"<a href='{safe_url}'>{safe_url}</a></p>"
        "</div>"
    )


async def send_transactional_email(
    to_email: str,
    to_name: str,
    subject: str,
    html_content: str,
) -> bool:
    """Send a transactional email via Brevo's free HTTPS REST API (300/day, no SMTP ports).

    Returns True when Brevo accepts the message, False if unconfigured or on delivery error.
    Never raises so core flows (invite creation, password reset) remain resilient.
    """
    api_key = (settings.BREVO_API_KEY or "").strip()
    sender_email = (settings.EMAIL_FROM or "").strip()
    if not api_key or not sender_email:
        logger.info("Brevo email skipped (BREVO_API_KEY or EMAIL_FROM not configured)")
        return False

    payload = {
        "sender": {
            "name": (settings.EMAIL_FROM_NAME or settings.APP_NAME or "Warden").strip(),
            "email": sender_email,
        },
        "to": [{"email": to_email, "name": to_name or to_email}],
        "subject": subject,
        "htmlContent": html_content,
    }
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                "https://api.brevo.com/v3/smtp/email",
                headers={
                    "api-key": api_key,
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                },
                json=payload,
            )
            if 200 <= resp.status_code < 300:
                return True
            logger.warning("Brevo API returned %s: %s", resp.status_code, resp.text[:240])
            return False
    except Exception as exc:
        logger.warning("Brevo email delivery failed: %s", exc)
        return False
