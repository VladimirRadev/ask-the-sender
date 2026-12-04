// Test helpers: a stand-in fetch that serves fixture folders as if they were web origins.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const DESKS = fileURLToPath(new URL("./fixtures/desks/", import.meta.url));

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

/**
 * Return a fetch that answers each origin from a list of fixture folders, first match wins,
 * so a "bad-*" overlay folder replaces single files of the "good" desk.
 *
 * :param routes: An object from origin, such as https://parcel.example, to folder names under fixtures/desks/.
 * :param options: missing: URL paths answered 404; noCors: URL paths sent without Access-Control-Allow-Origin.
 * :return: A fetch(url, init) that resolves to a Response.
 */
export function folderFetch(routes, { missing = [], noCors = [] } = {}) {
  return async (input) => {
    const url = new URL(String(input));
    const folders = routes[url.origin];
    if (!folders || missing.includes(url.pathname)) {
      return new Response("Not found", { status: 404 });
    }
    for (const folder of folders) {
      const file = path.join(DESKS, folder, decodeURIComponent(url.pathname));
      let body = null;
      try {
        body = await readFile(file);
      } catch (error) {
        continue;
      }
      const headers = { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" };
      if (!noCors.includes(url.pathname)) {
        headers["Access-Control-Allow-Origin"] = "*";
      }
      return new Response(body, { status: 200, headers });
    }
    return new Response("Not found", { status: 404 });
  };
}

/**
 * Return the routes of the fixture desk: the desk at https://parcel.example and its second
 * domain https://parcel-mail.example, each with an optional overlay folder in front.
 *
 * :param overlay: A folder under fixtures/desks/ that replaces files of "good", or null.
 * :param proofOverlay: A folder that replaces files of "good-proof", or null.
 * :return: The routes for folderFetch.
 */
export function deskRoutes(overlay = null, proofOverlay = null) {
  const desk = overlay ? [overlay, "good"] : ["good"];
  const proof = proofOverlay ? [proofOverlay, "good-proof"] : ["good-proof"];
  return {
    "https://parcel.example": desk,
    "http://parcel.example": desk,
    "https://parcel-mail.example": proof,
  };
}
