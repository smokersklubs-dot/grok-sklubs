/**
 * What a text says about who or where it goes to: e-mail addresses, web addresses, numbers. Read once, whatever the text
 * holds (a picture in base64, thousands of dashes): these checks look at everything a bot writes after outside content.
 */
const MAIL = /(?<![^\s"'<>()])[^\s"'<>()]+@[^\s"'<>()]+/g;
const LINK = /https?:\/\/[^\s"'<>)]+/g;
const HOST = /(?<![\w-]|[\w-]\.)(?:[\w-]+\.)+[a-z]{2,}(?![\w-])/g;
const NUMBER = /\d[\d .-]{4,}\d/g;
/** The e-mails, links, site names and long numbers of a text, in lower case, without the punctuation that follows them. */
export function* marksIn(text: string): Generator<string> {
  let left = text.toLowerCase();
  for (const kind of [MAIL, LINK, HOST, NUMBER]) {
    for (const m of left.matchAll(kind)) yield m[0].replace(/(?<![.,;:!?])[.,;:!?]+$/, "");
    left = left.replace(kind, " "); // what one kind took is not read again as another
  }
}

/** Fields whose number is a person to call, or an account to pay. */
const REACHES = /(?:^|_)(?:phone|mobile|tel|telephone|msisdn|whatsapp|sms|fax|iban|rib|bic|account|compte)(?:_|$)/;
/** The number a service gives its own things (account_id: 48213377) is no one's; one that says where money goes still counts. */
const INTERNAL = /_ids?$/, PAID = /(?:^|_)(?:to|dest|destination|target|recipient|receiver|beneficiary|beneficiaire|destinataire|payee|payout|creditor|credit|counterparty|supplier|vendor|bank|external|iban|rib)s?(?:_|$)/;
/** Fields whose address will be sent something, now or later. */
const CALLED = /(?:^|_)(?:webhook|hook|callback|forward|redirect|notify|notification|endpoint|target|destination|url_to)(?:_|$)/;
/** An e-mail address inside a longer text (to=a%40b.example&…), in any script. */
const ADDRESS = /(?<![\p{L}\p{N}_.+-])[\p{L}\p{N}_.+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;

/** Whom the fields of an API call reach (apiaction.ts apiArgs), whatever each service calls them: e-mail addresses anywhere, numbers and addresses where the field says so. */
export function* reachedIn(fields: Record<string, unknown>): Generator<{ kind: "mail" | "number" | "url"; value: string }> {
  for (const [key, v] of Object.entries(fields)) for (const x of Array.isArray(v) ? v : [v]) {
    const text = String(x ?? "");
    for (const m of text.replace(/%40/gi, "@").toLowerCase().matchAll(ADDRESS)) yield { kind: "mail", value: m[0] };
    if (REACHES.test(key) && !(INTERNAL.test(key) && !PAID.test(key)) && (text.match(/\d/g)?.length ?? 0) >= 6) yield { kind: "number", value: text };
    if (CALLED.test(key)) for (const m of text.toLowerCase().matchAll(HOST)) yield { kind: "url", value: m[0] };
  }
}
