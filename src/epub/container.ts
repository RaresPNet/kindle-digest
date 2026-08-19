export const CONTAINER_XML =
  `<?xml version="1.0" encoding="UTF-8"?>\n` +
  `<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n` +
  `<rootfiles>\n` +
  `<rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>\n` +
  `</rootfiles>\n` +
  `</container>\n`;

export const MIMETYPE = "application/epub+zip";

// E-ink has no colour, so interjection/footnote/pullquote markers must be
// structural (rules, indentation, an explicit byline) rather than tinted —
// DESIGN.md §8.2.
export const STYLE_CSS = `
body { font-family: serif; line-height: 1.4; }
h2 { margin-top: 1.5em; }

aside.interjection {
  margin: 1.5em 1em;
  padding: 0.75em 1em;
  border-top: 1px solid;
  border-bottom: 1px solid;
}
aside.interjection .byline {
  text-align: right;
  font-style: italic;
  margin-top: 0.5em;
  margin-bottom: 0;
}

aside.footnote {
  font-size: 0.85em;
  margin: 0.5em 0 1em 1em;
}

blockquote.pullquote {
  font-style: italic;
  margin: 1.5em 2em;
  border-left: 3px solid;
  padding-left: 1em;
}

figure { margin: 1.5em 0; text-align: center; }
figure img { max-width: 100%; }
figcaption { font-size: 0.85em; font-style: italic; }

ol.sources li { margin-bottom: 0.75em; }
ol.sources .supports { font-size: 0.9em; font-style: italic; }

section.colophon dt { font-weight: bold; margin-top: 0.5em; }
section.colophon dd { margin-left: 0; }
`;
