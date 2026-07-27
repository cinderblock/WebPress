import { Prose } from "~/components/Prose";
import type { DocumentRecord } from "../../webpress/documents";

/** Renders one page, resolved by the kernel's document route. */
export default function PageDocument({ doc }: { doc: DocumentRecord }) {
  return (
    <main id="main">
      <div className="container page-head">
        <h1>{doc.title}</h1>
      </div>
      <article className="container">
        <Prose html={doc.html} />
      </article>
    </main>
  );
}
