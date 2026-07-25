/**
 * Responsive iframe for third-party embeds (signup forms, donation widgets,
 * maps). A titled <iframe> keeps the site static while delegating the dynamic
 * behavior to the external service.
 */
export function EmbedFrame({
  src,
  title,
  height = 720,
}: {
  src: string;
  title: string;
  height?: number;
}) {
  return (
    <div className="embed-frame">
      <iframe
        src={src}
        title={title}
        height={height}
        loading="lazy"
        referrerPolicy="no-referrer-when-downgrade"
      />
      <p className="embed-frame__fallback muted">
        Trouble seeing the form?{" "}
        <a href={src} target="_blank" rel="noreferrer">
          Open it in a new tab
        </a>
        .
      </p>
    </div>
  );
}
