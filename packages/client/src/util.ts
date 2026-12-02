/**
 * Request body encoding. A descriptor that declares its body's media type has
 * the body encoded as that type: form fields for the two form types, JSON for
 * anything JSON-shaped, and the value as given for the rest (text, binary).
 */

const FORM_URLENCODED = "application/x-www-form-urlencoded";
const MULTIPART = "multipart/form-data";

/** The media type without its parameters (`; charset=…`), lowercased. */
const essence = (contentType: string): string =>
  (contentType.split(";")[0] ?? "").trim().toLowerCase();

/** Whether a media type is `multipart/form-data`. */
export const isMultipart = (contentType: string): boolean =>
  essence(contentType) === MULTIPART;

/**
 * A body's fields as form entries. An array becomes one entry per item under
 * the same name — OpenAPI's default for form fields — and absent values
 * (`undefined`, `null`) are left out.
 */
const formEntries = (body: object): [string, unknown][] =>
  Object.entries(body).flatMap(([name, value]) =>
    (Array.isArray(value) ? value : [value])
      .filter((item) => item !== undefined && item !== null)
      .map((item): [string, unknown] => [name, item]),
  );

/** A form field's text: dates as ISO 8601, nested objects as JSON. */
const fieldText = (value: unknown): string => {
  if (value instanceof Date) return value.toISOString();
  return typeof value === "object" ? JSON.stringify(value) : String(value);
};

/**
 * Encodes a request body as the given media type. A value that is not a
 * plain record of fields — a string, or the platform's own `FormData` /
 * `URLSearchParams` — is taken to be encoded already and passed through.
 */
export const serializeBody = (body: unknown, contentType: string): BodyInit => {
  const type = essence(contentType);
  const isFields =
    typeof body === "object" &&
    body !== null &&
    !(body instanceof FormData) &&
    !(body instanceof URLSearchParams) &&
    !(body instanceof Blob);

  if (type === FORM_URLENCODED && isFields) {
    const params = new URLSearchParams();
    for (const [name, value] of formEntries(body)) {
      params.append(name, fieldText(value));
    }
    return params;
  }
  if (type === MULTIPART && isFields) {
    const form = new FormData();
    for (const [name, value] of formEntries(body)) {
      // A Blob (or File) goes in as a file part; everything else as text.
      if (value instanceof Blob) form.append(name, value);
      else form.append(name, fieldText(value));
    }
    return form;
  }
  if (type.endsWith("/json") || type.endsWith("+json")) {
    return JSON.stringify(body);
  }
  return body as BodyInit;
};
