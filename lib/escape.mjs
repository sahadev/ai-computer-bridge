export function shellQuote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`
}

export function singleQuotedBody(value) {
  return String(value).replaceAll("'", "'\\''")
}

export function psSingleQuote(value) {
  return String(value).replaceAll("'", "''")
}

export function htmlEscape(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

export function headerValue(value) {
  return String(value).replace(/[\r\n"]/g, '_')
}

export function withTokenQuery(url, token) {
  if (!token) return url
  const separator = url.includes('?') ? '&' : '?'
  return `${url}${separator}token=${encodeURIComponent(token)}`
}

export function psArray(values) {
  const items = (Array.isArray(values) ? values : []).map((value) => `'${psSingleQuote(value)}'`)
  if (items.length === 0) return '@()'
  return `@(${items.join(',')})`
}
