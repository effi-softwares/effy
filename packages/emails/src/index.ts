// Every email the platform sends (email-kit, https://email-kit.dev). Templates: ../templates/<id>/. Sending: ./send.
export { ACCOUNT_ERASED_TEMPLATE, type DataFor, type TemplateId } from "./catalog.js";
export type { Audience } from "./audience.js";
export { render } from "./render.js";
export { identityFromEnv, MailConfigError, MAIL_ENV_KEYS } from "./config.js";
