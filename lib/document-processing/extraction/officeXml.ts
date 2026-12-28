/** An XML element of a Word or Excel file. */
interface XmlElement {
  content: string;
  /** Value of an attribute (without its namespace), or `undefined` when there is none. */
  attribute(name: string): string | undefined;
}

/**
 * The inside of a tag. Leaving out "<" keeps the search linear, however broken a file is.
 */
export const XML_ATTRIBUTES = `(?:"[^"<]*"|'[^'<]*'|[^<>"'])*?`;

/**
 * Every element with this name in document order, with any namespace prefix. Not for elements
 * that contain themselves.
 */
export function xmlElements(xml: string, name: string): XmlElement[] {
  const elements: XmlElement[] = [];
  const opening = new RegExp(`<((?:\\w+:)?${name})(?=[\\s/>])(${XML_ATTRIBUTES})(/?)>`, "g");
  for (let match = opening.exec(xml); match; match = opening.exec(xml)) {
    const [, tag, attributes, isEmpty] = match;
    let content = "";
    if (!isEmpty) {
      const start = opening.lastIndex;
      const end = xml.indexOf(`</${tag}>`, start);
      if (end < 0) break;
      content = xml.slice(start, end);
      opening.lastIndex = end;
    }
    elements.push({
      content,
      attribute(attributeName) {
        const value = attributes.match(
          new RegExp(`(?:^|\\s)(?:\\w+:)?${attributeName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`)
        );
        return value ? decodeXmlEntities(value[1] ?? value[2]) : undefined;
      },
    });
  }
  return elements;
}

const NAMED_ENTITIES: Record<string, string> = {
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  amp: "&",
};

/** Decodes the entities every XML file may use. Entities defined by the file are left alone. */
export function decodeXmlEntities(xml: string): string {
  return xml.replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|(\w+));/g, (whole, hex, decimal, name) => {
    if (name) return NAMED_ENTITIES[name] ?? whole;
    const codePoint = hex ? parseInt(hex, 16) : parseInt(decimal, 10);
    return codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : "";
  });
}
