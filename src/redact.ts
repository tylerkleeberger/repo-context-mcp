const CONNECTION_URI = /\b(?:postgres(?:ql)?|mongodb(?:\+srv)?|mysql|redis):\/\/[^\s)\]}>"']+/gi;
const TOKEN = /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9_]{16,}|AKIA[0-9A-Z]{16})\b/g;
const PRIVATE_KEY = /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g;
const ASSIGNMENT = /\b(api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|password|private[_-]?key)\b\s*[:=]\s*(["']?)([^\s,"'}]+)\2/gi;

export function redactText(input: string): string {
  return input
    .replace(PRIVATE_KEY, '[REDACTED_PRIVATE_KEY]')
    .replace(CONNECTION_URI, '[REDACTED_CONNECTION_URI]')
    .replace(TOKEN, '[REDACTED_TOKEN]')
    .replace(ASSIGNMENT, (_match, key: string) => `${key}=[REDACTED]`);
}
