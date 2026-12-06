// AppKit reserves U+F700-U+F747 for function keys (NSUpArrowFunctionKey to NSModeSwitchFunctionKey in NSEvent.h),
// and the arrow keys also carry their Carbon character codes 0x1C-0x1F (kLeftArrowCharCode to kDownArrowCharCode).
// WKWebView can hand either to the page as typed text; U+F8FF (the Apple logo) is real text and stays outside both ranges.
// The ranges are compared as numbers instead of matched with a regular expression: the Carbon codes are control
// characters, and spelling them out inside a regex literal is what lint/suspicious/noControlCharactersInRegex rejects.
function isFunctionKeyCodePoint(codePoint: number): boolean {
  return (codePoint >= 0x1c && codePoint <= 0x1f) || (codePoint >= 0xf700 && codePoint <= 0xf747);
}

export function hasFunctionKeyText(text: string): boolean {
  for (const character of text) {
    if (isFunctionKeyCodePoint(character.codePointAt(0) ?? 0)) return true;
  }
  return false;
}

export function onlyFunctionKeyText(text: string): boolean {
  let seen = false;
  for (const character of text) {
    if (!isFunctionKeyCodePoint(character.codePointAt(0) ?? 0)) return false;
    seen = true;
  }
  return seen;
}

export function functionKeyTextOffsets(text: string): number[] {
  const offsets: number[] = [];
  for (let index = 0; index < text.length; ) {
    const codePoint = text.codePointAt(index) ?? 0;
    if (isFunctionKeyCodePoint(codePoint)) offsets.push(index);
    index += codePoint > 0xffff ? 2 : 1;
  }
  return offsets;
}

export function withoutFunctionKeyText(text: string): string {
  let cleaned = "";
  for (let index = 0; index < text.length; ) {
    const codePoint = text.codePointAt(index) ?? 0;
    const width = codePoint > 0xffff ? 2 : 1;
    if (!isFunctionKeyCodePoint(codePoint)) cleaned += text.slice(index, index + width);
    index += width;
  }
  return cleaned;
}
