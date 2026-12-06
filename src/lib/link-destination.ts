const URL_SCHEME = /^[a-z][a-z0-9+.-]*:/iu;

export function isUrlWithScheme(href: string): boolean {
  return URL_SCHEME.test(href) || href.startsWith("//");
}

export function linkHrefForPath(path: string, fragment = ""): string {
  return `${encodeURI(path).replaceAll("#", "%23").replaceAll("?", "%3F")}${encodeURI(fragment)}`;
}

export function decodedHref(href: string): string {
  try {
    return decodeURI(href);
  } catch {
    return href;
  }
}

export function readableLinkHref(href: string): string {
  return isUrlWithScheme(href) ? href : decodedHref(href);
}
