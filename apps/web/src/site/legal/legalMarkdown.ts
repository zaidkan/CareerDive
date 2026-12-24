import { createElement, type ReactElement } from "react";
import Markdown, { defaultUrlTransform } from "react-markdown";

export function legalMarkdown(source: string): ReactElement {
  return createElement(Markdown, {
    children: source,
    urlTransform(url) {
      if (url === "TERMS.md") return "/terms";
      if (url === "PRIVACY-POLICY.md") return "/privacy";
      return defaultUrlTransform(url);
    },
  });
}
