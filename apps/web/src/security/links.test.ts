import { describe, expect, it } from "vitest";
import { safeLinkHref } from "./links";

describe("safeLinkHref", () => {
  it.each(["javascript:alert(1)", " JaVaScRiPt:alert(1)", "data:text/html,<script>", "vbscript:x", "file:///etc/passwd", "/relative", ""])(
    "blocks %s", (u) => expect(safeLinkHref(u)).toBeNull());
  it.each(["https://example.com/a?b=1", "http://example.com", "mailto:a@example.com"])(
    "allows %s", (u) => expect(safeLinkHref(u)).not.toBeNull());
});
