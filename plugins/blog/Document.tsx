import { Link } from "react-router";
import { Prose } from "~/components/Prose";
import { shortDate } from "~/lib/format";
import type { DocumentRecord } from "../../webpress/documents";
import type { Post } from "./types";

/** Renders one post, resolved by the kernel's document route. */
export default function PostDocument({ doc }: { doc: DocumentRecord }) {
  const post = doc as unknown as Post;
  return (
    <main id="main">
      <div className="container page-head">
        <p className="breadcrumb">
          <Link to="/blog">Blog</Link> · {post.categories[0] ?? "Post"}
        </p>
        <h1>{post.title}</h1>
        <p className="muted">{shortDate(post.date)}</p>
      </div>
      <article className="container">
        <Prose html={post.html} />
        <p style={{ marginTop: "2rem" }}>
          <Link to="/blog">← All posts</Link>
        </p>
      </article>
    </main>
  );
}
