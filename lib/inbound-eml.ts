/** Parse a forwarded confirmation .eml into the fields the inbound import route accepts. */
export type ParsedInboundEmail = {
  from: string;
  to: string[];
  subject: string;
  text: string;
};

function decodeHeader(value: string): string {
  return value.replace(/\r?\n[ \t]+/g, " ").trim();
}

function addresses(value: string): string[] {
  return value.split(",").map((part) => {
    const angle = /<([^>]+)>/.exec(part);
    return (angle ? angle[1] : part).trim();
  }).filter(Boolean);
}

export function parseInboundEml(raw: string): ParsedInboundEmail {
  const normalized = raw.replace(/\r\n/g, "\n");
  const split = normalized.indexOf("\n\n");
  const headerText = split >= 0 ? normalized.slice(0, split) : normalized;
  const body = split >= 0 ? normalized.slice(split + 2) : "";
  const headers = new Map<string, string>();
  for (const line of headerText.split("\n")) {
    const colon = line.indexOf(":");
    if (colon < 1 || /^[ \t]/.test(line)) continue;
    headers.set(line.slice(0, colon).trim().toLowerCase(), decodeHeader(line.slice(colon + 1)));
  }
  const text = body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return {
    from: addresses(headers.get("from") ?? "")[0] ?? "",
    to: addresses(headers.get("to") ?? ""),
    subject: headers.get("subject") ?? "",
    text,
  };
}
