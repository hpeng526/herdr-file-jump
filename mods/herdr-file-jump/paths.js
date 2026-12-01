export const MOD = "herdr-file-jump";
export const REQUEST = "herdr-file-jump.open";
export const REQUEST_TTL = 15000;

const validPath = (p) => typeof p === "string" && p.length > 0 && !/[\x00-\x1f\x7f]/.test(p);
const number = (n) => Number.isSafeInteger(n) && n > 0 && n <= 0xffffffff ? n : null;
const lineAnchor = /^L([1-9]\d*)(?:-L?[1-9]\d*)?$/;

export function parseLink(link, machine) {
  if (!validPath(link?.raw)) return null;
  const sandbox = /^sandbox:/i.test(link.raw);
  if (link.kind !== "file" && !(sandbox && link.kind === "url")) return null;
  let path = link.raw, line = number(link.line), column = number(link.column);
  if (/^file:/i.test(path)) {
    const uri = /^file:\/\/([^/]*)(\/[^?#]*)(?:\?[^#]*)?(?:#(.*))?$/i.exec(path)
      ?? /^file:()(\/[^?#]*)(?:\?[^#]*)?(?:#(.*))?$/i.exec(path);
    if (!uri || (uri[1] && ![machine, "localhost"].some(host => host?.toLowerCase() === uri[1].toLowerCase()))) return null;
    try { path = decodeURIComponent(uri[2]); } catch { return null; }
    const anchor = uri[3]?.match(lineAnchor);
    line = anchor ? number(Number(anchor[1])) : null;
    column = null;
  } else if (line) {
    // Herdr reports coordinates on plain links, but only verifies paths on this Mac.
    const match = /(?:#L(\d+)(?:-L?\d+)?|:(\d+)-L?\d+|:(\d+)(?::(\d+))?)\.?$/.exec(path);
    if (match && Number(match[1] ?? match[2] ?? match[3]) === line &&
        (match[4] === undefined ? !column : Number(match[4]) === column)) path = path.slice(0, match.index);
  }
  if (sandbox) {
    const uri = /^sandbox:(\/(?!\/)[^?#]+)(?:\?[^#]*)?(?:#(.*))?$/i.exec(path);
    if (!uri) return null;
    try { path = decodeURIComponent(uri[1]); } catch { return null; }
    if (path.startsWith("//")) return null;
    const anchor = uri[2]?.match(lineAnchor);
    if (anchor) {
      line = number(Number(anchor[1]));
      column = null;
    }
  }
  return validPath(path) ? { path, line, column: line ? column : null } : null;
}

export function recoverWrappedSandbox(text, fragment) {
  if (typeof text !== "string" || !validPath(fragment) || !fragment.startsWith("/")) return null;
  // Terminals can render Markdown links as a label followed by a parenthesized URI.
  // Require both parentheses and a wrap, rather than joining arbitrary output.
  const wrapped = /\([ \t]*(sandbox:\/[^\s()]+(?:\r?\n[ \t]*[^\s()]+){1,4})\)/gi;
  let found = null;
  for (const [, raw] of text.matchAll(wrapped)) {
    const uri = raw.replace(/\r?\n[ \t]*/g, "");
    const target = parseLink({ kind: "url", raw: uri });
    if (!target || target.path === fragment || !target.path.startsWith(fragment)) continue;
    if (found && (found.path !== target.path || found.line !== target.line)) return null;
    found = target;
  }
  return found;
}

export function absolutePath(path, cwd, home) {
  if (!validPath(path)) return null;
  if (path.startsWith("/")) return path;
  const useHome = path.startsWith("~/");
  const prefix = useHome ? home : cwd;
  if (!validPath(prefix) || !prefix.startsWith("/")) return null;
  // Keep '..' intact: the remote filesystem must resolve symlinks before it.
  return prefix.replace(/\/+$/, "") + "/" + (useHome ? path.slice(2) : path);
}

export function selectionAt(text, line, column) {
  if (!number(line)) return null;
  let start = 0;
  for (let n = 1; n < line; n++) {
    const next = text.indexOf("\n", start);
    if (next < 0) return null;
    start = next + 1;
  }
  const next = text.indexOf("\n", start);
  let end = next < 0 ? text.length : next;
  if (end > start && text[end - 1] === "\r") end--;
  if (!number(column)) return { start, end };
  const offset = Math.min(end, start + column - 1);
  return { start: offset, end: offset };
}
