import { PublicChapter } from "../ArtDirection.js";
import { navigate } from "../routes.js";
import { legalMarkdown } from "../legal/legalMarkdown.js";
import privacy from "../legal/privacy.md?raw";
import terms from "../legal/terms.md?raw";
import type { MouseEvent } from "react";
import "./LegalPage.css";

declare const __PRIVACY_HTML__: string;
declare const __TERMS_HTML__: string;

function followLegalLink(event: MouseEvent<HTMLDivElement>) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (!(event.target instanceof Element)) return;
  const path = event.target.closest("a")?.getAttribute("href");
  if (path !== "/privacy" && path !== "/terms") return;
  event.preventDefault();
  navigate(path);
}

export function LegalPage({ document }: { document: "privacy" | "terms" }) {
  return (
    <article className="legal-page">
      <PublicChapter surface="base" rhythm="standard" width="reading">
        {typeof __PRIVACY_HTML__ !== "undefined" ? (
          <div
            dangerouslySetInnerHTML={{ __html: document === "privacy" ? __PRIVACY_HTML__ : __TERMS_HTML__ }}
            onClick={followLegalLink}
          />
        ) : (
          <div onClick={followLegalLink}>
            {legalMarkdown(document === "privacy" ? privacy : terms)}
          </div>
        )}
      </PublicChapter>
    </article>
  );
}
