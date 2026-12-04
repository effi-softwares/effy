// Every email the platform sends (email-kit, https://email-kit.dev). Templates: ../templates/<id>/. Sending: ./send.
export { ACCOUNT_ERASED_TEMPLATE, CATALOG, templateIds, type DataFor, type SendPolicy, type TemplateId } from "./catalog.js";
export { profileFor, type Audience, type MailIdentity } from "./audience.js";
export { render, type RenderedMessage } from "./render.js";
export { identityFromEnv, MailConfigError, MAIL_ENV_KEYS } from "./config.js";
