const page = (title: string, paragraphs: string[]) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${title}</title><style>body{font:1rem/1.6 system-ui,sans-serif;max-width:40rem;margin:3rem auto;padding:0 1rem}</style></head>
<body><h1>${title}</h1>${paragraphs.map((text) => `<p>${text}</p>`).join("")}
<p><a href="/">Home</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></p></body></html>`;

/** The platforms ask for these addresses when an app is registered. */
export const PAGES: Record<string, string> = {
  "/": page("Vertical Publisher", [
    "A personal tool that schedules its owner's own videos on the owner's own accounts.",
    "It is not offered to other people, and nobody else can sign in.",
  ]),
  "/privacy": page("Privacy", [
    "This tool only handles the accounts of its owner. It keeps the permission that each platform grants, encrypted, and the list of the videos it has published.",
    "It collects no data from visitors, uses no cookies and shares nothing with third parties other than the platforms where the owner publishes.",
    "The owner can withdraw the permission at any time from the settings of each platform, and it is then deleted from here.",
  ]),
  "/terms": page("Terms", [
    "This tool is for the exclusive use of its owner, who is responsible for the content that is published with it.",
    "It is provided as is, without any warranty.",
  ]),
};
