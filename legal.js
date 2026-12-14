// Fills in the app name and support email on privacy.html / support.html from config.js
import { APP_NAME, SUPPORT_EMAIL } from "./config.js";
document.querySelectorAll("[data-app]").forEach((el) => (el.textContent = APP_NAME));
document.title = `${document.title} · ${APP_NAME}`;
document.querySelectorAll("[data-email]").forEach((el) => {
  if (SUPPORT_EMAIL) el.innerHTML = `<a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>`;
  else { el.textContent = "(support email coming soon)"; el.className = "missing"; }
});
