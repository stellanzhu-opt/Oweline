import sanitizeHtml from "sanitize-html";

const SAFE_STYLE_VALUES = [
  /^#[0-9a-f]{3,8}$/i,
  /^rgba?\([\d\s.,%]+\)$/i,
  /^[a-z0-9\s,"'_-]+$/i,
  /^\d+(?:\.\d+)?(?:px|em|rem|%)(?:\s+\d+(?:\.\d+)?(?:px|em|rem|%)){0,3}$/i,
  /^(?:none|solid|normal|bold|block|inline-block|left|center|right)$/i,
];

/** Sanitize stored email markup before displaying it in a sandboxed preview. */
export function sanitizeEmailPreview(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ["html", "body", "div", "p", "br", "strong", "em", "ul", "ol", "li", "table", "thead", "tbody", "tr", "td", "th", "h1", "h2", "h3", "a", "hr"],
    allowedAttributes: { a: ["href", "style", "rel", "target"], "*": ["style"] },
    allowedSchemes: ["https", "mailto"],
    allowedStyles: {
      "*": {
        color: SAFE_STYLE_VALUES,
        "background-color": SAFE_STYLE_VALUES,
        "font-family": SAFE_STYLE_VALUES,
        "font-size": SAFE_STYLE_VALUES,
        "font-weight": SAFE_STYLE_VALUES,
        margin: SAFE_STYLE_VALUES,
        "margin-top": SAFE_STYLE_VALUES,
        "margin-bottom": SAFE_STYLE_VALUES,
        padding: SAFE_STYLE_VALUES,
        border: SAFE_STYLE_VALUES,
        "border-top": SAFE_STYLE_VALUES,
        "border-radius": SAFE_STYLE_VALUES,
        "border-collapse": SAFE_STYLE_VALUES,
        "text-align": SAFE_STYLE_VALUES,
        "text-decoration": SAFE_STYLE_VALUES,
        display: SAFE_STYLE_VALUES,
        width: SAFE_STYLE_VALUES,
        "max-width": SAFE_STYLE_VALUES,
      },
    },
    transformTags: {
      a: (tagName, attribs) => ({
        tagName,
        attribs: {
          ...attribs,
          rel: "noopener noreferrer nofollow",
          target: "_blank",
        },
      }),
    },
  });
}
