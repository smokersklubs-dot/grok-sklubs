/** The fake mailboxes expose the exact plain-text MIME envelope actually posted
 * through /messages/send. No fixture data is copied from the approved tool args. */
export function sentCopy(id: string, wire: string, threadId = "t_new") {
  const [head, body] = wire.split("\r\n\r\n");
  const headers = head.split("\r\n").map(line => {
    const colon = line.indexOf(":");
    return { name: line.slice(0, colon), value: line.slice(colon + 1).trim() };
  });
  return { id, threadId, labelIds: ["SENT"], payload: {
    mimeType: "text/plain", headers, body: { data: Buffer.from(body, "base64").toString("base64url") },
  } };
}
