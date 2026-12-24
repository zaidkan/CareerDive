import { PublicChapter } from "../ArtDirection.js";
import { navigate } from "../routes.js";
import privacy from "../legal/privacy.md?legal-html";
import terms from "../legal/terms.md?legal-html";
import "./LegalPage.css";

export function LegalPage({ document }: { document: "privacy" | "terms" }) {
  return (
    <article className="legal-page">
      <PublicChapter surface="base" rhythm="standard" width="reading">
        <div
          dangerouslySetInnerHTML={{ __html: document === "privacy" ? privacy : terms }}
          onClick={(event) => {
            if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            if (!(event.target instanceof Element)) return;
            const path = event.target.closest("a")?.getAttribute("href");
            if (path !== "/privacy" && path !== "/terms") return;
            event.preventDefault();
            navigate(path);
          }}
        />
      </PublicChapter>
    </article>
  );
}
