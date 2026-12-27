import logging
import smtplib
from email.message import EmailMessage

from .config import get_settings

log = logging.getLogger("app.mail")


def configured() -> bool:
    s = get_settings()
    return bool(s.smtp_host and s.smtp_from)


def send(to: str, subject: str, body: str) -> None:
    s = get_settings()
    if not configured():
        log.warning("Email is not set up; message %r was not sent", subject)
        return
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = s.smtp_from, to, subject
    msg.set_content(body)
    try:
        with smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=15) as smtp:
            smtp.starttls()
            if s.smtp_user:
                smtp.login(s.smtp_user, s.smtp_password)
            smtp.send_message(msg)
    except OSError:
        log.exception("Could not send email %r", subject)
