import type { Publisher } from ".";

export const pullRequest: Publisher = {
  review: (git, draft, base) => git.findPull(draft, base),

  publish: ({ git, draft, base, who, changed, previewUrl, title }) => {
    const names = changed.map((f) => f.path.split("/").pop()).join(", ");
    return git.createPull({
      head: draft,
      base,
      title: title || `Content edits: ${names.slice(0, 60)}`,
      body:
        `Opened by **${who.email}** with the WebPress editor.\n\n` +
        changed.map((f) => `- ${f.status}: \`${f.path}\``).join("\n") +
        `\n\nPreview: ${previewUrl}`,
    });
  },
};
