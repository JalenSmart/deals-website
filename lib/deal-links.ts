export function dealIdFromSearch(search: string): string | null {
  const id = new URLSearchParams(search).get("deal");
  return id && id.length <= 300 && !/[\u0000-\u001f\u007f]/.test(id) ? id : null;
}

export function dealShareUrl(origin: string, id: string): string {
  const url = new URL("/", origin);
  url.searchParams.set("deal", id);
  return url.href;
}
